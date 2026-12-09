"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const test = require("node:test");
const checkoutHandler = require("../api/checkout-session");
const webhookHandler = require("../api/stripe-webhook");

const testEnv = {
    SUPABASE_URL: "https://shop-test.supabase.co",
    SUPABASE_ANON_KEY: "test-anon",
    SUPABASE_SERVICE_ROLE_KEY: "test-service-role",
    STRIPE_SECRET_KEY: "sk_test_only",
    STRIPE_WEBHOOK_SECRET: "whsec_test_only",
    STRIPE_SHIPPING_RATE_ID: "shr_test",
    STRIPE_AUTOMATIC_TAX_ENABLED: "false",
    ALLOWED_SHIPPING_COUNTRIES: "US,CA",
    SITE_URL: "https://shop.example"
};

function createResponse() {
    return {
        statusCode: 200,
        headers: {},
        setHeader(name, value) {
            this.headers[name] = value;
        },
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(data) {
            this.data = data;
            return this;
        }
    };
}

async function withTestConfig(run) {
    const previousEnv = Object.fromEntries(Object.keys(testEnv).map(key => [key, process.env[key]]));
    const previousFetch = global.fetch;
    Object.assign(process.env, testEnv);
    try {
        await run();
    } finally {
        for (const [key, value] of Object.entries(previousEnv)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
        global.fetch = previousFetch;
    }
}

test("checkout prices come from reserved database inventory, not the browser cart", async () => {
    await withTestConfig(async () => {
        let stripeForm;
        global.fetch = async (url, options = {}) => {
            if (String(url).includes("/rpc/reserve_order")) {
                return new Response(JSON.stringify({
                    id: "00000000-0000-4000-8000-000000000001",
                    reference: "SS-0123456789",
                    items: [{ product_id: "product-1", name: "Verified PC", unit_amount: 129900, quantity: 2 }]
                }), { status: 200 });
            }
            if (String(url).includes("api.stripe.com")) {
                assert.equal(options.headers["Idempotency-Key"], "shop-order-00000000-0000-4000-8000-000000000001");
                stripeForm = new URLSearchParams(options.body);
                return new Response(JSON.stringify({
                    id: "cs_test_checkout123",
                    url: "https://checkout.stripe.com/c/pay/cs_test_checkout123"
                }), { status: 200 });
            }
            if (String(url).includes("/rest/v1/orders?")) return new Response(null, { status: 204 });
            throw new Error(`Unexpected request: ${url}`);
        };

        const response = createResponse();
        await checkoutHandler({
            method: "POST",
            headers: {},
            body: { items: [{ productId: "product-1", quantity: 2, price: 0 }] }
        }, response);

        assert.equal(response.statusCode, 200);
        assert.match(response.data.url, /^https:\/\/checkout\.stripe\.com\//);
        assert.equal(stripeForm.get("line_items[0][price_data][unit_amount]"), "129900");
        assert.equal(stripeForm.get("line_items[0][quantity]"), "2");
        assert.equal(stripeForm.get("shipping_options[0][shipping_rate]"), "shr_test");
        assert.equal(stripeForm.get("shipping_address_collection[allowed_countries][1]"), "CA");
        assert.equal(stripeForm.get("metadata[order_id]"), "00000000-0000-4000-8000-000000000001");
    });
});

test("uncertain Stripe session creation does not release reserved inventory", async () => {
    await withTestConfig(async () => {
        let releaseRequested = false;
        global.fetch = async (url) => {
            if (String(url).includes("/rpc/reserve_order")) {
                return new Response(JSON.stringify({
                    id: "00000000-0000-4000-8000-000000000002",
                    reference: "SS-012345678A",
                    items: [{ product_id: "product-1", name: "Verified PC", unit_amount: 129900, quantity: 1 }]
                }), { status: 200 });
            }
            if (String(url).includes("api.stripe.com")) throw new Error("Network timeout after request.");
            if (String(url).includes("/rpc/release_reserved_order")) {
                releaseRequested = true;
                return new Response("true", { status: 200 });
            }
            throw new Error(`Unexpected request: ${url}`);
        };

        const response = createResponse();
        await checkoutHandler({
            method: "POST",
            headers: {},
            body: { items: [{ productId: "product-1", quantity: 1 }] }
        }, response);

        assert.equal(response.statusCode, 400);
        assert.equal(releaseRequested, false);
    });
});

test("invalid checkout carts are rejected before creating a session", async () => {
    await withTestConfig(async () => {
        let requested = false;
        global.fetch = async () => {
            requested = true;
            throw new Error("Checkout must not call a service for an invalid cart.");
        };
        const response = createResponse();
        await checkoutHandler({ method: "POST", headers: {}, body: { items: [] } }, response);
        assert.equal(response.statusCode, 400);
        assert.equal(requested, false);
    });
});

test("Stripe webhooks require a valid timestamped signature", async () => {
    await withTestConfig(async () => {
        let requested = false;
        global.fetch = async () => {
            requested = true;
            throw new Error("Invalid webhooks must not call Supabase.");
        };
        const body = Buffer.from(JSON.stringify({ type: "checkout.session.completed", data: { object: {} } }));
        const response = createResponse();
        await webhookHandler({
            method: "POST",
            headers: { "stripe-signature": "t=1,v1=invalid" },
            body
        }, response);
        assert.equal(response.statusCode, 400);
        assert.equal(requested, false);
    });
});

test("verified paid webhooks persist the confirmed order and customer details", async () => {
    await withTestConfig(async () => {
        const event = {
            type: "checkout.session.completed",
            data: {
                object: {
                    id: "cs_test_checkout123",
                    payment_status: "paid",
                    mode: "payment",
                    currency: "usd",
                    metadata: { order_id: "00000000-0000-4000-8000-000000000001" },
                    customer_details: { email: "buyer@example.com", name: "Test Buyer", phone: "+15550100" },
                    shipping_details: {
                        name: "Test Buyer",
                        address: { line1: "1 Main St", city: "Test City", country: "US", postal_code: "10001" }
                    },
                    amount_subtotal: 129900,
                    amount_total: 135000,
                    total_details: { amount_shipping: 5100, amount_tax: 0 }
                }
            }
        };
        const rawBody = Buffer.from(JSON.stringify(event));
        const timestamp = Math.floor(Date.now() / 1000);
        const signature = crypto.createHmac("sha256", testEnv.STRIPE_WEBHOOK_SECRET)
            .update(`${timestamp}.${rawBody.toString("utf8")}`)
            .digest("hex");
        let rpcBody;
        global.fetch = async (url, options = {}) => {
            assert.match(String(url), /\/rpc\/complete_reserved_order$/);
            rpcBody = JSON.parse(options.body);
            return new Response("true", { status: 200 });
        };

        const response = createResponse();
        await webhookHandler({
            method: "POST",
            headers: { "stripe-signature": `t=${timestamp},v1=${signature}` },
            body: rawBody
        }, response);

        assert.equal(response.statusCode, 200);
        assert.equal(rpcBody.p_customer_email, "buyer@example.com");
        assert.equal(rpcBody.p_shipping_address.city, "Test City");
        assert.equal(rpcBody.p_total_amount, 135000);
    });
});

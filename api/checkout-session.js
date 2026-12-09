"use strict";

const {
    getSiteUrl,
    requiredEnv,
    sendJson,
    stripeRequest,
    supabaseRequest,
    supabaseRpc
} = require("../lib/commerce");

function getAllowedCountries() {
    requiredEnv("ALLOWED_SHIPPING_COUNTRIES");
    const countries = (process.env.ALLOWED_SHIPPING_COUNTRIES || "")
        .split(",")
        .map(country => country.trim().toUpperCase())
        .filter(Boolean);
    if (!countries.length || countries.some(country => !/^[A-Z]{2}$/.test(country))) {
        const error = new Error("Configure ALLOWED_SHIPPING_COUNTRIES with ISO country codes.");
        error.code = "CONFIGURATION";
        throw error;
    }
    return countries;
}

function isValidCart(items) {
    return Array.isArray(items) &&
        items.length > 0 &&
        items.length <= 20 &&
        items.every(item =>
            item &&
            (typeof item.productId === "string" || typeof item.productId === "number") &&
            String(item.productId).length > 0 &&
            String(item.productId).length <= 120 &&
            Number.isInteger(item.quantity) &&
            item.quantity >= 1 &&
            item.quantity <= 10
        );
}

module.exports = async function handler(req, res) {
    if (req.method !== "POST") {
        res.setHeader("Allow", "POST");
        return sendJson(res, 405, { error: "Method not allowed." });
    }

    let order;
    let session;
    let stripeCreationAttempted = false;
    try {
        requiredEnv(
            "SUPABASE_URL",
            "SUPABASE_SERVICE_ROLE_KEY",
            "STRIPE_SECRET_KEY",
            "STRIPE_SHIPPING_RATE_ID",
            "SITE_URL",
            "ALLOWED_SHIPPING_COUNTRIES",
            "STRIPE_AUTOMATIC_TAX_ENABLED"
        );
        const allowedCountries = getAllowedCountries();
        if (!["true", "false"].includes(process.env.STRIPE_AUTOMATIC_TAX_ENABLED)) {
            const error = new Error("Set STRIPE_AUTOMATIC_TAX_ENABLED to true or false.");
            error.code = "CONFIGURATION";
            throw error;
        }
        if (!isValidCart(req.body?.items)) {
            return sendJson(res, 400, { error: "Your bag contains invalid items. Please review it and try again." });
        }

        const reserved = await supabaseRpc("reserve_order", {
            p_items: req.body.items.map(item => ({
                productId: String(item.productId),
                quantity: item.quantity
            })),
            p_currency: "usd"
        });
        order = Array.isArray(reserved) ? reserved[0] : reserved;
        if (!order?.id || !Array.isArray(order.items) || !order.items.length) {
            throw new Error("The inventory reservation returned an invalid order.");
        }

        const form = new URLSearchParams();
        const siteUrl = getSiteUrl();
        form.set("mode", "payment");
        form.set("success_url", `${siteUrl}/checkout-success.html?session_id={CHECKOUT_SESSION_ID}`);
        form.set("cancel_url", `${siteUrl}/yourproducts.html?checkout=cancelled`);
        form.set("client_reference_id", order.reference);
        form.set("customer_creation", "always");
        form.set("billing_address_collection", "required");
        form.set("phone_number_collection[enabled]", "true");
        form.set("expires_at", String(Math.floor(Date.now() / 1000) + 31 * 60));
        form.set("shipping_options[0][shipping_rate]", process.env.STRIPE_SHIPPING_RATE_ID);
        form.set("shipping_address_collection[allowed_countries][0]", allowedCountries[0]);
        allowedCountries.slice(1).forEach((country, index) => {
            form.set(`shipping_address_collection[allowed_countries][${index + 1}]`, country);
        });
        form.set("metadata[order_id]", order.id);
        form.set("payment_intent_data[metadata][order_id]", order.id);
        if (process.env.STRIPE_AUTOMATIC_TAX_ENABLED === "true") {
            form.set("automatic_tax[enabled]", "true");
        }

        order.items.forEach((item, index) => {
            form.set(`line_items[${index}][price_data][currency]`, "usd");
            form.set(`line_items[${index}][price_data][unit_amount]`, String(item.unit_amount));
            form.set(`line_items[${index}][price_data][product_data][name]`, item.name);
            form.set(`line_items[${index}][quantity]`, String(item.quantity));
        });

        stripeCreationAttempted = true;
        session = await stripeRequest("checkout/sessions", {
            form,
            idempotencyKey: `shop-order-${order.id}`
        });
        if (!session.id || !session.url) {
            throw new Error("Stripe did not return a checkout session.");
        }

        await supabaseRequest(`orders?id=eq.${encodeURIComponent(order.id)}`, {
            method: "PATCH",
            body: { stripe_session_id: session.id },
            prefer: "return=minimal"
        });
        return sendJson(res, 200, { url: session.url });
    } catch (error) {
        console.error("Could not start secure checkout:", error);
        if (order?.id) {
            let canReleaseReservation = !stripeCreationAttempted;
            if (session?.id) {
                try {
                    await stripeRequest(`checkout/sessions/${encodeURIComponent(session.id)}/expire`);
                    canReleaseReservation = true;
                } catch (expireError) {
                    console.error("Could not expire the unlinked Stripe checkout session:", expireError);
                }
            }
            if (canReleaseReservation) {
                try {
                    await supabaseRpc("release_reserved_order", {
                        p_order_id: order.id,
                        p_session_id: session?.id || null,
                        p_status: "failed"
                    });
                } catch (releaseError) {
                    console.error("Could not release reserved inventory:", releaseError);
                }
            }
        }

        const status = error.code === "CONFIGURATION" ? 503 : 400;
        return sendJson(res, status, {
            error: status === 503
                ? "Secure checkout is not configured yet."
                : "We could not start checkout. Your bag is still here; please check availability and try again."
        });
    }
};

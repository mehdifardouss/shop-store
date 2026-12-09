"use strict";

const crypto = require("node:crypto");
const { requiredEnv, sendJson, supabaseRpc } = require("../lib/commerce");

async function getRawBody(req) {
    if (Buffer.isBuffer(req.body)) {
        if (req.body.length > 1024 * 1024) throw new Error("Webhook body is too large.");
        return req.body;
    }
    if (typeof req.body === "string") {
        const body = Buffer.from(req.body);
        if (body.length > 1024 * 1024) throw new Error("Webhook body is too large.");
        return body;
    }
    if (req.body !== undefined) throw new Error("Webhook body was parsed before signature verification.");

    const chunks = [];
    let length = 0;
    for await (const chunk of req) {
        const buffer = Buffer.from(chunk);
        length += buffer.length;
        if (length > 1024 * 1024) throw new Error("Webhook body is too large.");
        chunks.push(buffer);
    }
    return Buffer.concat(chunks);
}

function isValidSignature(rawBody, signatureHeader, secret) {
    if (!signatureHeader) return false;
    const parts = signatureHeader.split(",").map(part => part.split("=", 2));
    const timestamp = parts.find(([key]) => key === "t")?.[1];
    const signatures = parts.filter(([key]) => key === "v1").map(([, value]) => value);
    if (!timestamp || !/^\d+$/.test(timestamp) ||
        Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;

    const expected = crypto.createHmac("sha256", secret)
        .update(`${timestamp}.${rawBody.toString("utf8")}`)
        .digest();
    return signatures.some(signature => {
        if (!/^[a-f0-9]{64}$/i.test(signature)) return false;
        const received = Buffer.from(signature, "hex");
        return received.length === expected.length && crypto.timingSafeEqual(received, expected);
    });
}

module.exports = async function handler(req, res) {
    if (req.method !== "POST") {
        res.setHeader("Allow", "POST");
        return sendJson(res, 405, { error: "Method not allowed." });
    }

    try {
        requiredEnv("STRIPE_WEBHOOK_SECRET", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY");
        const rawBody = await getRawBody(req);
        if (!isValidSignature(rawBody, req.headers["stripe-signature"], process.env.STRIPE_WEBHOOK_SECRET)) {
            return sendJson(res, 400, { error: "Invalid webhook signature." });
        }

        const event = JSON.parse(rawBody.toString("utf8"));
        const session = event.data?.object;
        if (event.type === "checkout.session.completed" ||
            event.type === "checkout.session.async_payment_succeeded") {
            if (session?.payment_status !== "paid") return sendJson(res, 200, { received: true });

            const orderId = session.metadata?.order_id;
            if (!orderId || !session.id || session.mode !== "payment" || session.currency !== "usd") {
                return sendJson(res, 400, { error: "Checkout session details are invalid." });
            }
            const customer = session.customer_details || {};
            const shipping = session.shipping_details ||
                session.collected_information?.shipping_details || null;
            const completed = await supabaseRpc("complete_reserved_order", {
                p_order_id: orderId,
                p_session_id: session.id,
                p_customer_email: customer.email || null,
                p_customer_name: customer.name || shipping?.name || null,
                p_customer_phone: customer.phone || null,
                p_shipping_address: shipping?.address || null,
                p_subtotal_amount: session.amount_subtotal || 0,
                p_shipping_amount: session.total_details?.amount_shipping || 0,
                p_tax_amount: session.total_details?.amount_tax || 0,
                p_total_amount: session.amount_total || 0
            });
            if (!completed) {
                console.error("Stripe confirmed payment but the reserved order could not be marked paid.");
                return sendJson(res, 500, { error: "Order confirmation will be retried." });
            }
        } else if (event.type === "checkout.session.expired" ||
            event.type === "checkout.session.async_payment_failed") {
            const orderId = session?.metadata?.order_id;
            if (orderId && session?.id) {
                await supabaseRpc("release_reserved_order", {
                    p_order_id: orderId,
                    p_session_id: session.id,
                    p_status: event.type === "checkout.session.async_payment_failed" ? "failed" : "cancelled"
                });
            }
        }

        return sendJson(res, 200, { received: true });
    } catch (error) {
        console.error("Could not process Stripe webhook:", error);
        return sendJson(res, 500, { error: "Webhook processing failed." });
    }
};

module.exports.config = {
    api: {
        bodyParser: false
    }
};

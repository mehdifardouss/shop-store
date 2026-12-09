"use strict";

const { sendJson, stripeRequest, supabaseRequest } = require("../lib/commerce");

module.exports = async function handler(req, res) {
    if (req.method !== "GET") {
        res.setHeader("Allow", "GET");
        return sendJson(res, 405, { error: "Method not allowed." });
    }

    const sessionId = new URL(req.url, "http://localhost").searchParams.get("session_id") || "";
    if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId)) {
        return sendJson(res, 400, { error: "Invalid checkout reference." });
    }

    try {
        const session = await stripeRequest(`checkout/sessions/${encodeURIComponent(sessionId)}`, {
            method: "GET"
        });
        if (session.payment_status !== "paid") {
            return sendJson(res, 200, { status: session.status === "expired" ? "expired" : "pending" });
        }

        const query = new URLSearchParams({
            select: "reference,status,total_amount,currency",
            stripe_session_id: `eq.${sessionId}`,
            limit: "1"
        });
        const orders = await supabaseRequest(`orders?${query.toString()}`);
        const order = orders[0];
        if (!order || order.status !== "paid") {
            return sendJson(res, 200, { status: "processing" });
        }

        return sendJson(res, 200, {
            status: "paid",
            reference: order.reference,
            total: order.total_amount,
            currency: order.currency
        });
    } catch (error) {
        console.error("Could not verify checkout status:", error);
        const status = error.code === "CONFIGURATION" ? 503 : 502;
        return sendJson(res, status, { error: "Payment confirmation is temporarily unavailable." });
    }
};

"use strict";

const { requiredEnv, sendJson, supabaseBaseUrl, supabaseRequest } = require("../../lib/commerce");

module.exports = async function handler(req, res) {
    if (req.method !== "GET") {
        res.setHeader("Allow", "GET");
        return sendJson(res, 405, { error: "Method not allowed." });
    }

    try {
        requiredEnv("SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "ADMIN_EMAILS");
        const accessToken = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
        if (!accessToken) return sendJson(res, 401, { error: "Sign in to view orders." });

        const authResponse = await fetch(`${supabaseBaseUrl()}/auth/v1/user`, {
            headers: {
                apikey: process.env.SUPABASE_ANON_KEY,
                Authorization: `Bearer ${accessToken}`
            }
        });
        if (!authResponse.ok) return sendJson(res, 401, { error: "Your session is invalid or expired." });

        const user = await authResponse.json();
        const admins = process.env.ADMIN_EMAILS.split(",")
            .map(email => email.trim().toLowerCase())
            .filter(Boolean);
        if (!user.email || !admins.includes(user.email.toLowerCase())) {
            return sendJson(res, 403, { error: "This account is not authorized to view store orders." });
        }

        const query = new URLSearchParams({
            select: "id,reference,status,currency,subtotal_amount,shipping_amount,tax_amount,total_amount,customer_email,customer_name,customer_phone,shipping_address,created_at,paid_at,order_items(id,product_id,product_name,unit_amount,quantity)",
            order: "created_at.desc",
            limit: "200"
        });
        const orders = await supabaseRequest(`orders?${query.toString()}`);
        return sendJson(res, 200, { orders });
    } catch (error) {
        console.error("Could not load admin order dashboard:", error);
        const status = error.code === "CONFIGURATION" ? 503 : 500;
        return sendJson(res, status, { error: "The order dashboard is temporarily unavailable." });
    }
};

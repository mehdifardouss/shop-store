"use strict";

const { requiredEnv, sendJson } = require("../lib/commerce");

module.exports = function handler(req, res) {
    if (req.method !== "GET") {
        res.setHeader("Allow", "GET");
        return sendJson(res, 405, { error: "Method not allowed." });
    }

    try {
        requiredEnv("SUPABASE_URL", "SUPABASE_ANON_KEY");
        return sendJson(res, 200, {
            supabaseUrl: process.env.SUPABASE_URL,
            supabaseAnonKey: process.env.SUPABASE_ANON_KEY
        });
    } catch (error) {
        console.error("Could not load public dashboard configuration:", error);
        return sendJson(res, 503, { error: "Dashboard authentication is not configured." });
    }
};

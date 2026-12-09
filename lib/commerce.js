"use strict";

function requiredEnv(...names) {
    const missing = names.filter(name => !process.env[name]);
    if (missing.length) {
        const error = new Error(`Missing server configuration: ${missing.join(", ")}`);
        error.code = "CONFIGURATION";
        throw error;
    }
}

function supabaseBaseUrl() {
    return process.env.SUPABASE_URL.replace(/\/+$/, "");
}

async function supabaseRequest(path, { method = "GET", body, prefer } = {}) {
    requiredEnv("SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY");
    const headers = {
        apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
        Accept: "application/json"
    };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (prefer) headers.Prefer = prefer;

    const response = await fetch(`${supabaseBaseUrl()}/rest/v1/${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body)
    });
    const text = await response.text();
    let data = null;
    if (text) {
        try {
            data = JSON.parse(text);
        } catch {
            throw new Error("Supabase returned an invalid response.");
        }
    }
    if (!response.ok) {
        const error = new Error(data?.message || `Supabase request failed (${response.status}).`);
        error.status = response.status;
        throw error;
    }
    return data;
}

async function supabaseRpc(name, body) {
    return supabaseRequest(`rpc/${encodeURIComponent(name)}`, {
        method: "POST",
        body
    });
}

async function stripeRequest(path, { method = "POST", form, idempotencyKey } = {}) {
    requiredEnv("STRIPE_SECRET_KEY");
    const response = await fetch(`https://api.stripe.com/v1/${path}`, {
        method,
        headers: {
            Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
            ...(form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
            ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {})
        },
        body: form ? form.toString() : undefined
    });
    const data = await response.json();
    if (!response.ok) {
        const error = new Error(data?.error?.message || `Stripe request failed (${response.status}).`);
        error.status = response.status;
        throw error;
    }
    return data;
}

function sendJson(res, status, data) {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.status(status).json(data);
}

function getSiteUrl() {
    requiredEnv("SITE_URL");
    const site = new URL(process.env.SITE_URL);
    if (site.protocol !== "https:" && site.hostname !== "localhost") {
        throw new Error("SITE_URL must use HTTPS.");
    }
    return site.origin;
}

module.exports = {
    getSiteUrl,
    requiredEnv,
    sendJson,
    stripeRequest,
    supabaseBaseUrl,
    supabaseRequest,
    supabaseRpc
};

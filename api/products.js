"use strict";

const { sendJson, supabaseRequest } = require("../lib/commerce");

module.exports = async function handler(req, res) {
    if (req.method !== "GET") {
        res.setHeader("Allow", "GET");
        return sendJson(res, 405, { error: "Method not allowed." });
    }

    try {
        const query = new URL(req.url, "http://localhost").searchParams;
        const parameters = new URLSearchParams({
            select: "id,name,description,price,stock,category_name,category_id,image",
            active: "eq.true",
            order: "name.asc",
            limit: "200"
        });
        const categoryId = query.get("categoryId");
        if (categoryId) {
            if (!/^[a-zA-Z0-9_-]{1,60}$/.test(categoryId)) {
                return sendJson(res, 400, { error: "Invalid category." });
            }
            parameters.set("category_id", `eq.${categoryId}`);
        }

        const products = await supabaseRequest(`products?${parameters.toString()}`);
        return sendJson(res, 200, products.map(product => ({
            id: product.id,
            name: product.name,
            description: product.description,
            price: Number(product.price),
            stock: product.stock,
            categoryName: product.category_name,
            categoryId: product.category_id,
            image: product.image
        })));
    } catch (error) {
        console.error("Could not load the product catalog:", error);
        const status = error.code === "CONFIGURATION" ? 503 : 500;
        return sendJson(res, status, { error: "The product catalog is temporarily unavailable." });
    }
};

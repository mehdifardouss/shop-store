"use strict";

const crypto = require("node:crypto");

const SOURCE_URL = process.env.PRODUCTS_SOURCE_URL ||
    "http://localhost:3000/api/products?categoryId=2";
const IMAGE_TYPES = new Set(["image/avif", "image/jpeg", "image/png", "image/webp"]);

function requiredEnv(name) {
    if (!process.env[name]) throw new Error(`Set ${name} in the environment before importing products.`);
    return process.env[name];
}

async function requestJson(url, options = {}) {
    const response = await fetch(url, options);
    if (!response.ok) throw new Error(`Request failed (${response.status}): ${url}`);
    return response;
}

async function hostedImage(image, sourceOrigin, productId, supabaseUrl, serviceKey) {
    if (!image) return "";
    const imageUrl = new URL(image, `${sourceOrigin}/`);
    if (imageUrl.origin !== sourceOrigin) {
        if (imageUrl.protocol !== "https:" || imageUrl.username || imageUrl.password) {
            throw new Error(`Product ${productId} has a non-HTTPS external image URL.`);
        }
        return imageUrl.href;
    }

    const response = await requestJson(imageUrl.href, {
        signal: AbortSignal.timeout(10000)
    });
    const contentType = (response.headers.get("content-type") || "").split(";")[0].toLowerCase();
    if (!IMAGE_TYPES.has(contentType)) {
        throw new Error(`Product ${productId} image has an unsupported content type.`);
    }
    const imageBuffer = Buffer.from(await response.arrayBuffer());
    if (!imageBuffer.length || imageBuffer.length > 8 * 1024 * 1024) {
        throw new Error(`Product ${productId} image is empty or larger than 8 MB.`);
    }

    const extension = contentType.split("/")[1].replace("jpeg", "jpg");
    const objectName = `${crypto.createHash("sha256").update(String(productId)).digest("hex")}.${extension}`;
    const storageUrl = `${supabaseUrl}/storage/v1/object/product-images/${objectName}`;
    const upload = await fetch(storageUrl, {
        method: "POST",
        headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
            "Content-Type": contentType,
            "x-upsert": "true"
        },
        body: imageBuffer
    });
    if (!upload.ok) throw new Error(`Could not upload image for product ${productId} (${upload.status}).`);
    return `${supabaseUrl}/storage/v1/object/public/product-images/${objectName}`;
}

async function main() {
    const supabaseUrl = requiredEnv("SUPABASE_URL").replace(/\/+$/, "");
    const serviceKey = requiredEnv("SUPABASE_SERVICE_ROLE_KEY");
    const sourceUrl = new URL(SOURCE_URL);
    if (sourceUrl.protocol !== "https:" && sourceUrl.hostname !== "localhost" && sourceUrl.hostname !== "127.0.0.1") {
        throw new Error("PRODUCTS_SOURCE_URL must use HTTPS, except for a local development API.");
    }

    const sourceResponse = await requestJson(sourceUrl.href, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(10000)
    });
    const products = await sourceResponse.json();
    if (!Array.isArray(products) || !products.length) {
        throw new Error("The product API returned no products. Nothing was imported.");
    }

    const rows = [];
    for (const product of products) {
        const price = Number(product.price);
        const stock = Number(product.stock);
        if (product.id === null || product.id === undefined ||
            !String(product.name || "").trim() ||
            !Number.isFinite(price) || price <= 0 || price > 999999.99 ||
            !Number.isInteger(stock) || stock < 0) {
            throw new Error("The source catalog contains an invalid product. Nothing was imported.");
        }

        rows.push({
            id: String(product.id),
            name: String(product.name).trim(),
            description: String(product.description || ""),
            price: price.toFixed(2),
            stock,
            category_name: String(product.categoryName || "Other"),
            category_id: product.categoryId === null || product.categoryId === undefined
                ? null
                : String(product.categoryId),
            image: await hostedImage(
                String(product.image || ""),
                sourceUrl.origin,
                product.id,
                supabaseUrl,
                serviceKey
            ),
            active: true,
            updated_at: new Date().toISOString()
        });
    }

    for (let index = 0; index < rows.length; index += 100) {
        const batch = rows.slice(index, index + 100);
        const response = await fetch(`${supabaseUrl}/rest/v1/products?on_conflict=id`, {
            method: "POST",
            headers: {
                apikey: serviceKey,
                Authorization: `Bearer ${serviceKey}`,
                "Content-Type": "application/json",
                Prefer: "resolution=merge-duplicates,return=minimal"
            },
            body: JSON.stringify(batch)
        });
        if (!response.ok) {
            throw new Error(`Supabase rejected the product import (${response.status}): ${await response.text()}`);
        }
    }

    console.log(`Imported ${rows.length} products into Supabase. Inventory is now managed there; do not re-import unless you intend to reset stock.`);
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});

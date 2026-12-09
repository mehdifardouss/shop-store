"use strict";

const LEGACY_API_PREVIEW_PORTS = ["5501", "8765"];
const isLocalStaticPreview = ["localhost", "127.0.0.1"].includes(window.location.hostname) &&
    LEGACY_API_PREVIEW_PORTS.includes(window.location.port);
const PRODUCTS_API_URL = isLocalStaticPreview
    ? "http://localhost:3000/api/products"
    : "/api/products";
const CHEAPSHARK_DEALS_API_URL = "https://www.cheapshark.com/api/1.0/deals?storeID=1&upperPrice=60&pageSize=60&sortBy=Deal%20Rating&desc=1&onSale=1&country=US";
const DUMMYJSON_CATEGORIES = ["laptops", "tablets", "mobile-accessories"];
const CART_STORAGE_KEY = "shop-store-cart-v1";
const CURRENCY_FORMATTER = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD"
});
const OFFLINE_PRODUCT_PREVIEWS = [
    {
        name: "PlayStation 5",
        category: "Console preview",
        description: "A centerpiece for gaming nights, streaming, and shared living-room play."
    },
    {
        name: "Wireless controller",
        category: "Controller preview",
        description: "A handheld-control concept for comfortable sessions and quick-access buttons."
    },
    {
        name: "Gaming headset",
        category: "Audio preview",
        description: "An over-ear audio concept for focused play and clearer team conversations."
    },
    {
        name: "Compact gaming keyboard",
        category: "Desk setup preview",
        description: "A compact desk-accessory concept for a tidy, responsive gaming setup."
    }
];

const state = {
    products: [],
    cart: readCart(),
    toastTimeout: null
};

const elements = {
    productList: document.querySelector(".products-list"),
    catalogStatus: document.getElementById("catalog-status"),
    resultCount: document.getElementById("result-count"),
    search: document.querySelector(".search"),
    categoryFilter: document.querySelector(".bycategorie"),
    stockFilter: document.querySelector(".bystock"),
    priceFilter: document.querySelector(".byprix"),
    sortFilter: document.querySelector(".byrelevance"),
    categoryList: document.getElementById("category-list"),
    cartItems: document.getElementById("cart-items"),
    cartPageItems: document.getElementById("cart-page-items"),
    cartTotal: document.getElementById("cart-total"),
    cartPageTotal: document.getElementById("cart-page-total"),
    checkoutTotal: document.getElementById("checkout-total"),
    cartDialog: document.getElementById("cart-dialog"),
    detailDialog: document.getElementById("detail-dialog"),
    detailContent: document.getElementById("detail-content"),
    checkoutDialog: document.getElementById("checkout-dialog"),
    toast: document.getElementById("toast")
};

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[character]);
}

function formatPrice(value) {
    return CURRENCY_FORMATTER.format(value);
}

function productKey(product) {
    return String(product.id);
}

function readCart() {
    try {
        const savedCart = localStorage.getItem(CART_STORAGE_KEY);
        if (!savedCart) return [];

        const parsedCart = JSON.parse(savedCart);
        if (!Array.isArray(parsedCart)) {
            console.error("Saved cart data is not a list. Starting with an empty cart.");
            return [];
        }

        return parsedCart
            .filter(item => item && (typeof item.id === "string" || typeof item.id === "number"))
            .map(item => {
                const price = Number(item.price);
                const stock = Number(item.stock);
                const quantity = Number(item.quantity);
                if (!Number.isFinite(price) || price <= 0 || price > 999999.99 ||
                    !Number.isInteger(stock) || stock < 0 ||
                    !Number.isInteger(quantity) || quantity < 1 || quantity > stock || quantity > 10) {
                    return null;
                }

                return {
                    id: String(item.id),
                    name: String(item.name || "Product"),
                    description: String(item.description || ""),
                    price,
                    stock,
                    categoryName: String(item.categoryName || "Other"),
                    categoryId: item.categoryId === null || item.categoryId === undefined ? null : String(item.categoryId),
                    image: String(item.image || ""),
                    source: item.source === "cheapshark" || item.source === "dummyjson" ? item.source : "local",
                    quantity
                };
            })
            .filter(Boolean);
    } catch (error) {
        console.error("Could not restore the saved shopping bag:", error);
        return [];
    }
}

function saveCart() {
    try {
        localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(state.cart));
    } catch (error) {
        console.error("Could not save the shopping bag in this browser:", error);
        showToast("Your browser could not save the bag. It may not be available next time.");
    }
}

function resolveImage(image) {
    if (!image) return "";
    try {
        const apiUrl = new URL(PRODUCTS_API_URL, window.location.origin);
        const url = new URL(image, `${apiUrl.origin}/`);
        return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
    } catch (error) {
        console.warn("Skipping an invalid product image URL.");
        return "";
    }
}

async function fetchJSON(url, timeout = 5000) {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), timeout);
    try {
        const response = await fetch(url, {
            headers: { Accept: "application/json" },
            signal: controller.signal
        });
        if (!response.ok) throw new Error(`Request returned HTTP ${response.status}.`);
        return await response.json();
    } finally {
        window.clearTimeout(timeoutId);
    }
}

function normalizeProduct(product) {
    const price = Number(product.price);
    const stock = Number(product.stock);
    if (product.id === null || product.id === undefined || !String(product.name || "").trim() ||
        !Number.isFinite(price) || price <= 0 || price > 999999.99 ||
        !Number.isFinite(stock) || stock < 0) {
        return null;
    }

    return {
        id: String(product.id),
        name: String(product.name).trim(),
        description: String(product.description || ""),
        price,
        stock: Math.floor(stock),
        categoryName: String(product.categoryName || "Other"),
        categoryId: product.categoryId === null || product.categoryId === undefined
            ? null
            : String(product.categoryId),
        image: String(product.image || ""),
        source: "local"
    };
}

function normalizeCheapSharkDeal(deal) {
    if (!deal || typeof deal !== "object") return null;

    const price = Number(deal.salePrice);
    const normalPrice = Number(deal.normalPrice);
    const steamAppId = String(deal.steamAppID || "");
    const ratingPercent = Number(deal.steamRatingPercent);
    const ratingCount = Number(deal.steamRatingCount);
    if (!/^\d+$/.test(steamAppId) ||
        !String(deal.title || "").trim() || !Number.isFinite(price) || price < 0 ||
        !Number.isFinite(normalPrice) || normalPrice < price ||
        !Number.isFinite(ratingPercent) || ratingPercent < 70 ||
        !Number.isFinite(ratingCount) || ratingCount < 100) {
        return null;
    }

    const image = String(deal.thumb || "");
    const ratingText = String(deal.steamRatingText || "").trim();
    const description = `Current Steam offer. Players rate it ${ratingText.toLowerCase()} (${ratingPercent}% positive, ${ratingCount.toLocaleString("en-US")} reviews). This listing opens on Steam and is not sold by Shop Store.`;

    return {
        id: `steam-${steamAppId}`,
        name: String(deal.title).trim(),
        description,
        price,
        normalPrice,
        savings: Number(deal.savings) || 0,
        stock: 1,
        categoryName: "PC games",
        categoryId: "steam-pc-games",
        image: image.startsWith("https://") ? image : "",
        source: "cheapshark",
        storeName: "Steam",
        steamRatingText: ratingText,
        steamRatingPercent: ratingPercent,
        steamRatingCount: ratingCount,
        externalUrl: `https://store.steampowered.com/app/${steamAppId}/`
    };
}

function normalizeDemoHardwareProduct(product) {
    if (!product || typeof product !== "object") return null;

    const price = Number(product.price);
    const stock = Number(product.stock);
    const category = String(product.category || "");
    const isAudioAccessory = category === "mobile-accessories" &&
        /airpods|beats flex|echo plus|homepod mini/i.test(String(product.title || ""));
    if (product.id === null || product.id === undefined || !String(product.title || "").trim() ||
        !Number.isFinite(price) || price < 0 || !Number.isFinite(stock) || stock < 0 ||
        (category !== "laptops" && category !== "tablets" && !isAudioAccessory)) {
        return null;
    }

    const categoryName = category === "laptops"
        ? "Laptops"
        : category === "tablets" ? "Tablets" : "Audio accessories";
    const image = String(product.thumbnail || product.images?.[0] || "");

    return {
        id: `dummyjson-${product.id}`,
        name: String(product.title).trim(),
        description: String(product.description || "Product details supplied by the demo catalog."),
        price,
        stock: Math.floor(stock),
        categoryName,
        categoryId: categoryName.toLowerCase().replace(/\s+/g, "-"),
        image,
        source: "dummyjson",
        brand: String(product.brand || ""),
        rating: Number(product.rating) || null,
        warrantyInformation: String(product.warrantyInformation || ""),
        shippingInformation: String(product.shippingInformation || "")
    };
}

function productImage(product, className = "") {
    const image = resolveImage(product.image);
    if (!image) {
        return `<div class="product-image-placeholder ${className}" aria-label="No product image available">Image coming soon</div>`;
    }
    return `<img class="${className}" src="${escapeHTML(image)}" alt="${escapeHTML(product.name)}" loading="lazy">`;
}

function categoryKey(product) {
    return product.categoryId || product.categoryName.toLocaleLowerCase();
}

function renderCategories() {
    if (!elements.categoryList) return;

    const categories = new Map();
    state.products.forEach(product => {
        const key = categoryKey(product);
        if (!categories.has(key)) categories.set(key, product);
    });

    if (!categories.size) {
        elements.categoryList.innerHTML = '<p class="muted" data-category-status>No categories available right now.</p>';
        return;
    }

    elements.categoryList.innerHTML = Array.from(categories.entries()).map(([key, product], index) => `
        <button class="category-card category-tone-${index % 4}" type="button" data-category="${escapeHTML(key)}">
            ${productImage(product, "category-image")}
            <span class="category-card-copy"><span class="category-index">0${index + 1}</span><strong>${escapeHTML(product.categoryName)}</strong><span>Explore the edit <span aria-hidden="true">→</span></span></span>
        </button>
    `).join("");

    if (elements.categoryFilter) {
        const selected = elements.categoryFilter.value;
        elements.categoryFilter.innerHTML = '<option value="all">All categories</option>' +
            Array.from(categories.entries()).map(([key, product]) =>
                `<option value="${escapeHTML(key)}">${escapeHTML(product.categoryName)}</option>`
            ).join("");
        elements.categoryFilter.value = categories.has(selected) ? selected : "all";
    }
}

function getVisibleProducts() {
    const query = elements.search ? elements.search.value.trim().toLocaleLowerCase() : "";
    const selectedCategory = elements.categoryFilter ? elements.categoryFilter.value : "all";
    const selectedStock = elements.stockFilter ? elements.stockFilter.value : "all";
    const maximumPrice = elements.priceFilter ? Number(elements.priceFilter.value) : 0;
    const sort = elements.sortFilter ? elements.sortFilter.value : "featured";

    const products = state.products.filter(product => {
        const matchesQuery = !query ||
            product.name.toLocaleLowerCase().includes(query) ||
            product.description.toLocaleLowerCase().includes(query) ||
            product.categoryName.toLocaleLowerCase().includes(query);
        const matchesCategory = selectedCategory === "all" || categoryKey(product) === selectedCategory;
        const matchesStock = selectedStock === "all" ||
            (selectedStock === "in-stock" && product.stock > 0) ||
            (selectedStock === "out-of-stock" && product.stock === 0);
        const matchesPrice = !maximumPrice || product.price <= maximumPrice;
        return matchesQuery && matchesCategory && matchesStock && matchesPrice;
    });

    if (sort === "price-asc") products.sort((a, b) => a.price - b.price);
    if (sort === "price-desc") products.sort((a, b) => b.price - a.price);
    if (sort === "name-asc") products.sort((a, b) => a.name.localeCompare(b.name));
    return products;
}

function renderProducts() {
    if (!elements.productList) return;

    const products = getVisibleProducts();
    elements.productList.setAttribute("aria-busy", "false");
    if (elements.resultCount) {
        elements.resultCount.textContent = `${products.length} ${products.length === 1 ? "item" : "items"}`;
    }
    if (elements.catalogStatus) elements.catalogStatus.textContent = "";

    if (!products.length) {
        elements.productList.innerHTML = `
            <div class="empty-state">
                <span aria-hidden="true">⌕</span>
                <h3>No products found</h3>
                <p>Try a different search or clear the filters to see the full collection.</p>
                <button class="button button-dark" type="button" data-action="clear-filters">Clear filters</button>
            </div>`;
        return;
    }

    elements.productList.innerHTML = products.map(product => {
        const isExternalDeal = product.source === "cheapshark";
        const isDemoProduct = product.source === "dummyjson" || isExternalDeal;
        const availability = isExternalDeal
            ? "Steam deal"
            : product.source === "dummyjson"
                ? "Demo listing"
                : product.stock > 0 ? "Available" : "Out of stock";
        const originalPrice = isExternalDeal && product.normalPrice > product.price
            ? `<del class="product-original-price">${formatPrice(product.normalPrice)}</del>`
            : "";
        const addButton = `<button class="add-to-cart" type="button" data-action="add" data-id="${escapeHTML(product.id)}" ${product.stock < 1 ? "disabled" : ""} aria-label="Add ${escapeHTML(product.name)} to ${isDemoProduct ? "demo " : ""}bag"><span aria-hidden="true">+</span> Add to ${isDemoProduct ? "demo " : ""}bag</button>`;
        const action = isExternalDeal
            ? `<div class="deal-actions"><a class="steam-store-link" href="${escapeHTML(product.externalUrl)}" target="_blank" rel="noopener noreferrer">View on Steam ↗</a></div>`
            : product.source === "dummyjson"
                ? '<span class="preview-unavailable">Sample listing — not for sale</span>'
                : addButton;

        return `
            <article class="product-card" data-product-id="${escapeHTML(product.id)}">
                <button class="product-image-button" type="button" data-action="details" data-id="${escapeHTML(product.id)}" aria-label="View details for ${escapeHTML(product.name)}">
                    <span class="product-stock ${isDemoProduct ? "demo-listing" : product.stock > 0 ? "" : "is-out"}">${availability}</span>
                    ${isExternalDeal && product.savings > 0 ? `<span class="deal-discount">${Math.round(product.savings)}% off</span>` : ""}
                    ${productImage(product, "product-image")}
                </button>
                <div class="product-card-copy">
                    <p class="product-category">${escapeHTML(product.categoryName)}</p>
                    <button class="product-name" type="button" data-action="details" data-id="${escapeHTML(product.id)}">${escapeHTML(product.name)}</button>
                    <p class="product-description">${escapeHTML(product.description || "A considered find for everyday life.")}</p>
                    ${isDemoProduct ? '<p class="demo-product-note">External listing — not sold here</p>' : ""}
                    <div class="product-card-footer">
                        <span class="product-pricing">
                            <strong class="product-price">${formatPrice(product.price)}</strong>
                            ${originalPrice}
                        </span>
                        ${action}
                    </div>
                </div>
            </article>`;
    }).join("");
}

async function loadProducts() {
    if (elements.catalogStatus) elements.catalogStatus.textContent = "Loading current Steam deals…";
    if (elements.productList) elements.productList.setAttribute("aria-busy", "true");

    if (isLocalStaticPreview) {
        try {
            const data = await fetchJSON(PRODUCTS_API_URL, 3500);
            if (!Array.isArray(data)) throw new Error("The product API response was not a list.");

            const products = data.map(normalizeProduct).filter(Boolean);
            if (products.length) {
                state.products = products;
                renderCategories();
                renderProducts();
                return;
            }
            console.info("The local product API has no products; trying Steam game deals.");
        } catch (error) {
            console.info("The local product API is unavailable; trying Steam game deals.", error);
        }
    }

    try {
        const deals = await fetchJSON(CHEAPSHARK_DEALS_API_URL, 10000);
        if (!Array.isArray(deals)) throw new Error("The public game deals response was not a list.");
        state.products = deals.map(normalizeCheapSharkDeal).filter(Boolean);

        if (!state.products.length) throw new Error("The public game deals API returned no well-rated offers.");
        renderCategories();
        renderProducts();
        if (elements.catalogStatus) {
            elements.catalogStatus.innerHTML = `Steam price data via <a href="https://apidocs.cheapshark.com/" target="_blank" rel="noopener noreferrer">CheapShark</a>. Visit the official Steam listing to buy; these offers are not sold by Shop Store and cannot be purchased through our checkout.`;
        }
    } catch (error) {
        console.error("Could not load live PC game deals:", error);
        if (elements.productList) {
            elements.productList.setAttribute("aria-busy", "false");
            elements.productList.innerHTML = `
                <div class="catalog-offline">
                    <div class="empty-state error-state">
                        <span aria-hidden="true">!</span>
                        <h3>Live products are temporarily unavailable</h3>
                        <p>Both product sources are unavailable right now. Try again shortly.</p>
                        <button class="button button-dark" type="button" data-action="retry">Try again</button>
                    </div>
                    <div class="catalog-preview-grid">
                        ${OFFLINE_PRODUCT_PREVIEWS.map(product => `
                            <article class="product-card product-preview-card">
                                <div class="product-image-button preview-image">
                                    <span class="product-stock">Sample image</span>
                                    <img class="product-image" src="src/PS5.png" alt="PlayStation 5 image reused for this visual sample" width="894" height="629" loading="lazy">
                                </div>
                                <div class="product-card-copy">
                                    <p class="product-category">${escapeHTML(product.category)}</p>
                                    <h3 class="product-preview-name">${escapeHTML(product.name)}</h3>
                                    <p class="product-description">${escapeHTML(product.description)}</p>
                                    <div class="product-card-footer">
                                        <span class="preview-unavailable">Preview only - Not for sale</span>
                                    </div>
                                </div>
                            </article>
                        `).join("")}
                    </div>
                </div>`;
        }
        if (elements.catalogStatus) elements.catalogStatus.textContent = "Live product sources are temporarily unavailable.";
        if (elements.categoryList) elements.categoryList.innerHTML =
            '<p class="muted" data-category-status>Categories will appear when the collection is available.</p>';
        if (elements.resultCount) elements.resultCount.textContent = "";
    }
}

async function loadHardwareProducts() {
    if (elements.catalogStatus) elements.catalogStatus.textContent = "Loading computers and accessories…";
    if (elements.productList) elements.productList.setAttribute("aria-busy", "true");

    try {
        const localProducts = await fetchJSON(`${PRODUCTS_API_URL}?categoryId=2`, 3500);
        if (!Array.isArray(localProducts)) throw new Error("The electronics catalog response was not a list.");

        const availableLocalProducts = localProducts.map(normalizeProduct).filter(Boolean);
        if (availableLocalProducts.length) {
            state.products = availableLocalProducts;
            renderCategories();
            renderProducts();
            if (elements.catalogStatus) {
                elements.catalogStatus.textContent = "Products loaded from your local electronics catalog.";
            }
            return;
        }
        if (!isLocalStaticPreview) {
            throw new Error("The verified store inventory is empty.");
        }
    } catch (error) {
        if (!isLocalStaticPreview) {
            console.error("Could not load verified hardware inventory:", error);
            renderHardwareUnavailable();
            return;
        }
        console.info("The local electronics catalog is unavailable; trying the hardware demo catalog.", error);
    }

    try {
        const results = await Promise.allSettled(DUMMYJSON_CATEGORIES.map(category =>
            fetchJSON(`https://dummyjson.com/products/category/${category}?limit=30`, 10000)
        ));
        const responses = results
            .filter(result => result.status === "fulfilled")
            .map(result => result.value);
        if (!responses.length) {
            const failedRequest = results.find(result => result.status === "rejected");
            throw failedRequest ? failedRequest.reason : new Error("No hardware categories were returned.");
        }

        state.products = responses
            .filter(response => response && Array.isArray(response.products))
            .flatMap(response => response.products)
            .map(normalizeDemoHardwareProduct)
            .filter(Boolean);
        if (!state.products.length) throw new Error("The hardware demo catalog returned no supported products.");

        renderCategories();
        renderProducts();
        if (elements.catalogStatus) {
            elements.catalogStatus.innerHTML = `Sample product data and images via <a href="https://dummyjson.com/docs/products" target="_blank" rel="noopener noreferrer">DummyJSON</a>. Prices and inventory are examples only; orders here are saved as local demos. Console hardware is not included in this sample API.`;
        }
    } catch (error) {
        console.error("Could not load computer and accessory products:", error);
        renderHardwareUnavailable();
    }
}

function renderHardwareUnavailable() {
    if (elements.productList) {
        elements.productList.setAttribute("aria-busy", "false");
        elements.productList.innerHTML = `
            <div class="empty-state error-state">
                <span aria-hidden="true">!</span>
                <h3>Verified hardware inventory is unavailable</h3>
                <p>Purchases are paused until the real store catalog can be reached.</p>
                <button class="button button-dark" type="button" data-action="retry-hardware">Try again</button>
            </div>`;
    }
    if (elements.catalogStatus) elements.catalogStatus.textContent = "The verified computer and accessory catalog could not be reached.";
    if (elements.categoryList) elements.categoryList.innerHTML =
        '<p class="muted" data-category-status>Categories will appear when verified products are available.</p>';
    if (elements.resultCount) elements.resultCount.textContent = "";
}

function cartItemCount() {
    return state.cart.reduce((total, item) => total + item.quantity, 0);
}

function cartSubtotal() {
    return state.cart.reduce((total, item) => total + item.price * item.quantity, 0);
}

function cartItemMarkup(item) {
    const demoNote = item.source === "cheapshark"
        ? '<p class="cart-demo-note">External Steam listing — not sold here</p>'
        : item.source === "dummyjson"
            ? '<p class="cart-demo-note">Sample listing — not purchasable</p>'
            : "";
    return `
        <article class="cart-line">
            ${productImage(item, "cart-line-image")}
            <div class="cart-line-info">
                <p class="product-category">${escapeHTML(item.categoryName)}</p>
                <h3>${escapeHTML(item.name)}</h3>
                ${demoNote}
                <p class="cart-line-price">${formatPrice(item.price)} each</p>
                <div class="quantity-control" aria-label="Quantity for ${escapeHTML(item.name)}">
                    <button type="button" data-action="decrease" data-id="${escapeHTML(item.id)}" aria-label="Decrease quantity of ${escapeHTML(item.name)}" ${item.quantity <= 1 ? "disabled" : ""}>−</button>
                    <span>${item.quantity}</span>
                    <button type="button" data-action="increase" data-id="${escapeHTML(item.id)}" aria-label="Increase quantity of ${escapeHTML(item.name)}" ${item.quantity >= Math.min(item.stock, 10) ? "disabled" : ""}>+</button>
                </div>
            </div>
            <div class="cart-line-end"><strong>${formatPrice(item.price * item.quantity)}</strong>
                <button class="remove-item" type="button" data-action="remove" data-id="${escapeHTML(item.id)}">Remove</button>
            </div>
        </article>`;
}

function renderCart() {
    document.querySelectorAll("[data-cart-count]").forEach(counter => {
        counter.textContent = String(cartItemCount());
        counter.setAttribute("aria-label", `${cartItemCount()} items in your bag`);
    });

    const itemsMarkup = state.cart.length
        ? state.cart.map(cartItemMarkup).join("")
        : `<div class="cart-empty"><span aria-hidden="true">✳</span><h3>Your bag is taking a breather.</h3><p>When something catches your eye, it will be right here.</p><a class="button button-dark" href="pc-store.html#catalog">Browse hardware</a></div>`;

    if (elements.cartItems) elements.cartItems.innerHTML = itemsMarkup;
    if (elements.cartPageItems) {
        elements.cartPageItems.innerHTML = state.cart.length
            ? `${itemsMarkup}<button class="clear-cart" type="button" data-action="clear-cart">Remove all items</button>`
            : itemsMarkup;
    }

    const subtotal = formatPrice(cartSubtotal());
    [elements.cartTotal, elements.cartPageTotal, elements.checkoutTotal].forEach(total => {
        if (total) {
            const label = total === elements.checkoutTotal ? "Products subtotal" : "Subtotal";
            total.innerHTML = `${label} <strong>${subtotal}</strong>`;
        }
    });
    document.querySelectorAll(".checkout-trigger").forEach(button => {
        const hasUnverifiedItems = state.cart.some(item => item.source !== "local");
        button.disabled = state.cart.length === 0 || hasUnverifiedItems;
        button.title = hasUnverifiedItems ? "Remove external and sample listings before purchasing." : "";
    });
}

function showToast(message) {
    if (!elements.toast) return;
    elements.toast.textContent = message;
    elements.toast.classList.add("is-visible");
    window.clearTimeout(state.toastTimeout);
    state.toastTimeout = window.setTimeout(() => elements.toast.classList.remove("is-visible"), 2800);
}

function addToCart(id, quantity = 1) {
    const product = state.products.find(item => productKey(item) === String(id));
    if (!product) {
        showToast("That product is no longer available.");
        return;
    }
    if (product.source !== "local") {
        showToast("This listing is not sold by Shop Store.");
        return;
    }
    if (!Number.isInteger(quantity) || quantity < 1) {
        showToast("Choose a quantity of at least one.");
        return;
    }
    if (product.stock < 1) {
        showToast("This item is currently out of stock.");
        return;
    }

    const existing = state.cart.find(item => item.id === productKey(product));
    if (existing) {
        if (existing.quantity + quantity > Math.min(product.stock, 10)) {
            showToast("You've reached the available stock for this item.");
            return;
        }
        existing.quantity += quantity;
    } else {
        if (quantity > Math.min(product.stock, 10)) {
            showToast("The selected quantity exceeds available stock.");
            return;
        }
        state.cart.push({ ...product, quantity });
    }
    saveCart();
    renderCart();
    showToast(`${product.name} added to your bag.`);
}

function updateQuantity(id, amount) {
    const item = state.cart.find(product => product.id === String(id));
    if (!item) return;

    const nextQuantity = item.quantity + amount;
    if (nextQuantity < 1 || nextQuantity > Math.min(item.stock, 10)) {
        showToast(nextQuantity < 1 ? "Quantity must be at least one." : "You've reached the available stock for this item.");
        return;
    }
    item.quantity = nextQuantity;
    saveCart();
    renderCart();
}

function removeFromCart(id) {
    state.cart = state.cart.filter(item => item.id !== String(id));
    saveCart();
    renderCart();
    showToast("Item removed from your bag.");
}

function openProductDetails(id) {
    const product = state.products.find(item => productKey(item) === String(id));
    if (!product || !elements.detailDialog || !elements.detailContent) return;

    const isExternalDeal = product.source === "cheapshark";
    const isDemoProduct = isExternalDeal || product.source === "dummyjson";
    const price = isExternalDeal && product.normalPrice > product.price
        ? `<p class="detail-price">${formatPrice(product.price)} <del class="product-original-price">${formatPrice(product.normalPrice)}</del></p>`
        : `<p class="detail-price">${formatPrice(product.price)}</p>`;
    const dealInfo = isExternalDeal
        ? `<p class="detail-stock">External Steam offer · Purchases are completed on Steam, not through Shop Store.</p>
            ${product.steamRatingText && product.steamRatingPercent ? `<p class="deal-rating">Steam players: ${escapeHTML(product.steamRatingText)} (${product.steamRatingPercent}% positive, ${product.steamRatingCount.toLocaleString("en-US")} reviews)</p>` : ""}`
        : product.source === "dummyjson"
            ? `<p class="detail-stock">Demo catalog listing · not real stock or shipping.</p>
                ${product.brand ? `<p class="deal-rating">Brand: ${escapeHTML(product.brand)}</p>` : ""}
                ${product.rating ? `<p class="deal-rating">Sample catalog rating: ${product.rating} / 5</p>` : ""}
                ${product.warrantyInformation ? `<p class="deal-rating">${escapeHTML(product.warrantyInformation)}</p>` : ""}
                ${product.shippingInformation ? `<p class="deal-rating">${escapeHTML(product.shippingInformation)}</p>` : ""}`
        : `<p class="detail-stock ${product.stock < 1 ? "is-out" : ""}">${product.stock > 0 ? `${product.stock} available` : "Currently out of stock"}</p>`;
    const action = isExternalDeal
        ? `<a class="button button-primary" href="${escapeHTML(product.externalUrl)}" target="_blank" rel="noopener noreferrer">View the Steam listing <span aria-hidden="true">↗</span></a>`
        : isDemoProduct
            ? '<p class="detail-stock">Sample catalog preview · not available to purchase.</p>'
            : `<label class="detail-quantity">Quantity
                <input type="number" min="1" max="${Math.min(product.stock, 10)}" value="1" data-detail-quantity ${product.stock < 1 ? "disabled" : ""}>
            </label>
            <button class="button button-primary" type="button" data-action="add" data-id="${escapeHTML(product.id)}" ${product.stock < 1 ? "disabled" : ""}>Add to ${isDemoProduct ? "demo " : ""}bag</button>`;

    elements.detailContent.innerHTML = `
        <div class="detail-layout">
            <div class="detail-image-wrap">${productImage(product, "detail-image")}</div>
            <div class="detail-copy">
                <p class="eyebrow">${escapeHTML(product.categoryName)}</p>
                <h2 id="detail-title">${escapeHTML(product.name)}</h2>
                ${price}
                <p class="detail-description">${escapeHTML(product.description || "A considered find for everyday life.")}</p>
                ${dealInfo}
                ${action}
            </div>
        </div>`;
    elements.detailDialog.showModal();
}

function openCheckout() {
    if (!state.cart.length) {
        showToast("Your bag is empty.");
        return;
    }
    if (state.cart.some(item => item.source !== "local")) {
        showToast("Only verified store products can be purchased. Remove sample items from your bag first.");
        return;
    }
    const form = document.getElementById("checkout-form");
    const message = document.getElementById("checkout-message");
    if (form) form.reset();
    if (message) message.textContent = "";
    renderCart();
    if (elements.cartDialog && elements.cartDialog.open) elements.cartDialog.close();
    if (elements.checkoutDialog) elements.checkoutDialog.showModal();
}

async function startSecureCheckout(form) {
    const message = document.getElementById("checkout-message");
    const submitButton = form.querySelector('button[type="submit"]');
    if (submitButton) {
        submitButton.disabled = true;
        submitButton.textContent = "Connecting to secure checkout…";
    }
    if (message) {
        message.classList.remove("is-success");
        message.textContent = "";
    }

    try {
        const response = await fetch("/api/checkout-session", {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({
                items: state.cart.map(item => ({
                    productId: item.id,
                    quantity: item.quantity
                }))
            })
        });
        const responseText = await response.text();
        let data = {};
        try {
            data = responseText ? JSON.parse(responseText) : {};
        } catch {
            throw new Error("Secure checkout is unavailable. Please try again later.");
        }
        if (!response.ok) throw new Error(data.error || "Secure checkout is unavailable.");
        if (!data.url || !/^https:\/\/checkout\.stripe\.com\//.test(data.url)) {
            throw new Error("The secure payment provider returned an invalid checkout link.");
        }
        window.location.assign(data.url);
    } catch (error) {
        console.error("Could not open secure checkout:", error);
        if (message) message.textContent = error.message || "Secure checkout could not be opened. Your bag is unchanged.";
        if (submitButton) {
            submitButton.disabled = false;
            submitButton.textContent = "Continue to secure payment";
        }
    }
}

function handleDocumentClick(event) {
    const target = event.target instanceof Element ? event.target.closest("[data-action], [data-close-dialog], .checkout-trigger") : null;
    if (!target) return;

    if (target.matches("[data-close-dialog]")) {
        target.closest("dialog")?.close();
    } else if (target.matches(".checkout-trigger")) {
        openCheckout();
    } else {
        const { action, id } = target.dataset;
        if (action === "open-cart" && elements.cartDialog) elements.cartDialog.showModal();
        if (action === "add") {
            const quantityInput = elements.detailDialog?.open
                ? elements.detailContent.querySelector("[data-detail-quantity]")
                : null;
            addToCart(id, quantityInput ? Number(quantityInput.value) : 1);
        }
        if (action === "details") openProductDetails(id);
        if (action === "increase") updateQuantity(id, 1);
        if (action === "decrease") updateQuantity(id, -1);
        if (action === "remove") removeFromCart(id);
        if (action === "clear-cart") {
            state.cart = [];
            saveCart();
            renderCart();
            showToast("Your bag is now empty.");
        }
        if (action === "retry") loadProducts();
        if (action === "retry-hardware") loadHardwareProducts();
        if (action === "clear-filters") clearFilters();
    }
}

function clearFilters() {
    if (elements.search) elements.search.value = "";
    if (elements.categoryFilter) elements.categoryFilter.value = "all";
    if (elements.stockFilter) elements.stockFilter.value = "all";
    if (elements.priceFilter) elements.priceFilter.value = "all";
    if (elements.sortFilter) elements.sortFilter.value = "featured";
    renderProducts();
}

function setupNavigation() {
    const menuButton = document.querySelector(".menu-toggle");
    const navigation = document.getElementById("primary-navigation");
    if (!menuButton || !navigation) return;

    menuButton.addEventListener("click", () => {
        const isOpen = menuButton.getAttribute("aria-expanded") === "true";
        menuButton.setAttribute("aria-expanded", String(!isOpen));
        menuButton.setAttribute("aria-label", isOpen ? "Open navigation" : "Close navigation");
        navigation.classList.toggle("is-open", !isOpen);
    });
    navigation.addEventListener("click", event => {
        if (event.target instanceof HTMLAnchorElement) {
            menuButton.setAttribute("aria-expanded", "false");
            menuButton.setAttribute("aria-label", "Open navigation");
            navigation.classList.remove("is-open");
        }
    });
}

function setupCheckout() {
    const form = document.getElementById("checkout-form");
    if (!form) return;
    form.addEventListener("submit", event => {
        event.preventDefault();
        startSecureCheckout(form);
    });
}

function setupScrollEffects() {
    const backToTop = document.querySelector(".back-to-top");
    if (backToTop) {
        window.addEventListener("scroll", () => {
            backToTop.classList.toggle("is-visible", window.scrollY > 560);
        }, { passive: true });
    }

    const animatedItems = document.querySelectorAll(".section-heading, .category-card, .product-card, .story-section, .faq-layout");
    if ("IntersectionObserver" in window && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        const observer = new IntersectionObserver(entries => {
            entries.forEach(entry => {
                if (!entry.isIntersecting) return;
                entry.target.classList.add("is-revealed");
                observer.unobserve(entry.target);
            });
        }, { threshold: 0.08 });
        animatedItems.forEach(item => {
            item.classList.add("reveal-on-scroll");
            observer.observe(item);
        });
    }
}

function initializeStore() {
    document.addEventListener("click", handleDocumentClick);

    if (elements.search) elements.search.addEventListener("input", renderProducts);
    if (elements.categoryFilter) elements.categoryFilter.addEventListener("change", renderProducts);
    if (elements.stockFilter) elements.stockFilter.addEventListener("change", renderProducts);
    if (elements.priceFilter) elements.priceFilter.addEventListener("change", renderProducts);
    if (elements.sortFilter) elements.sortFilter.addEventListener("change", renderProducts);
    document.querySelectorAll(".reset").forEach(button => button.addEventListener("click", clearFilters));

    if (elements.categoryList) {
        elements.categoryList.addEventListener("click", event => {
            const button = event.target.closest("[data-category]");
            if (!button || !elements.categoryFilter) return;
            elements.categoryFilter.value = button.dataset.category;
            renderProducts();
            document.getElementById("catalog")?.scrollIntoView({ behavior: "smooth" });
        });
    }

    setupNavigation();
    setupCheckout();
    setupScrollEffects();
    if (new URLSearchParams(window.location.search).get("checkout") === "cancelled") {
        showToast("Payment was not completed. Your bag is still saved.");
    }
    const year = document.getElementById("current-year");
    if (year) year.textContent = String(new Date().getFullYear());

    renderCart();
    if (document.body.dataset.catalogMode === "hardware") {
        loadHardwareProducts();
    } else if (elements.productList || elements.categoryList) {
        loadProducts();
    }
}

initializeStore();

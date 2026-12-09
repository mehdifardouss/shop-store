"use strict";

const ADMIN_TOKEN_KEY = "shop-store-admin-session";
const statusMessage = document.getElementById("admin-status");
const loginPanel = document.getElementById("admin-login-panel");
const dashboard = document.getElementById("admin-dashboard");
const loginForm = document.getElementById("admin-login-form");
const loginMessage = document.getElementById("admin-login-message");
const orderList = document.getElementById("admin-orders");
let publicConfig;

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[character]);
}

function money(amount, currency) {
    return new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: String(currency || "usd").toUpperCase()
    }).format(Number(amount || 0) / 100);
}

function showLogin(message = "Sign in with an authorized administrator account.") {
    dashboard.hidden = true;
    loginPanel.hidden = false;
    statusMessage.textContent = message;
}

function addressText(address) {
    if (!address || typeof address !== "object") return "No delivery address recorded";
    return [
        address.line1,
        address.line2,
        [address.city, address.state, address.postal_code].filter(Boolean).join(", "),
        address.country
    ].filter(Boolean).join(" · ");
}

function renderStats(orders) {
    const paid = orders.filter(order => order.status === "paid");
    const revenue = paid.reduce((total, order) => total + Number(order.total_amount || 0), 0);
    document.getElementById("admin-stats").innerHTML = `
        <article class="admin-stat"><span>Orders shown</span><strong>${orders.length}</strong></article>
        <article class="admin-stat"><span>Paid orders</span><strong>${paid.length}</strong></article>
        <article class="admin-stat"><span>Recorded paid revenue</span><strong>${money(revenue, "usd")}</strong></article>`;
}

function renderOrder(order) {
    const safeStatus = ["pending", "paid", "failed", "cancelled", "refunded"].includes(order.status)
        ? order.status
        : "unknown";
    const items = Array.isArray(order.order_items) ? order.order_items : [];
    const itemMarkup = items.length
        ? items.map(item => `
            <li>
                <span>${escapeHTML(item.product_name)} × ${Number(item.quantity)}</span>
                <strong>${money(Number(item.unit_amount) * Number(item.quantity), order.currency)}</strong>
            </li>`).join("")
        : "<li>No order items recorded</li>";
    const date = new Date(order.created_at);
    const createdAt = Number.isNaN(date.getTime()) ? "Unknown date" : date.toLocaleString();
    const details = [
        order.customer_name && `<p><strong>Customer:</strong> ${escapeHTML(order.customer_name)}</p>`,
        order.customer_email && `<p><strong>Email:</strong> <a href="mailto:${escapeHTML(order.customer_email)}">${escapeHTML(order.customer_email)}</a></p>`,
        order.customer_phone && `<p><strong>Phone:</strong> ${escapeHTML(order.customer_phone)}</p>`,
        `<p><strong>Delivery:</strong> ${escapeHTML(addressText(order.shipping_address))}</p>`
    ].filter(Boolean).join("");

    return `
        <article class="admin-order">
            <div class="admin-order-heading">
                <div><h3>${escapeHTML(order.reference)}</h3><time>${escapeHTML(createdAt)}</time></div>
                <span class="order-status order-status-${safeStatus}">${escapeHTML(safeStatus)}</span>
            </div>
            <ul class="admin-order-items">${itemMarkup}</ul>
            <div class="admin-order-breakdown">
                <p><span>Items subtotal</span><strong>${money(order.subtotal_amount, order.currency)}</strong></p>
                <p><span>Shipping</span><strong>${money(order.shipping_amount, order.currency)}</strong></p>
                <p><span>Tax</span><strong>${money(order.tax_amount, order.currency)}</strong></p>
                <p class="admin-order-total"><span>${safeStatus === "paid" ? "Paid total" : "Order total"}</span><strong>${money(order.total_amount, order.currency)}</strong></p>
            </div>
            <details><summary>Customer and delivery details</summary><div class="admin-customer-details">${details || "<p>No customer details recorded.</p>"}</div></details>
        </article>`;
}

async function loadOrders() {
    const token = sessionStorage.getItem(ADMIN_TOKEN_KEY);
    if (!token) return showLogin();

    statusMessage.textContent = "Loading orders…";
    try {
        const response = await fetch("/api/admin/orders", {
            headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
            cache: "no-store"
        });
        const result = await response.json();
        if (response.status === 401 || response.status === 403) {
            sessionStorage.removeItem(ADMIN_TOKEN_KEY);
            return showLogin(result.error || "Your session expired. Please sign in again.");
        }
        if (!response.ok) throw new Error(result.error || "The order dashboard is unavailable.");

        const orders = Array.isArray(result.orders) ? result.orders : [];
        renderStats(orders);
        orderList.innerHTML = orders.length
            ? orders.map(renderOrder).join("")
            : '<div class="admin-empty">No orders have been paid yet.</div>';
        loginPanel.hidden = true;
        dashboard.hidden = false;
        statusMessage.textContent = `${orders.length} recent orders loaded.`;
    } catch (error) {
        console.error("Could not load orders:", error);
        statusMessage.textContent = error.message || "The order dashboard is unavailable.";
        if (dashboard.hidden) loginPanel.hidden = false;
    }
}

async function initializeDashboard() {
    const year = document.getElementById("current-year");
    if (year) year.textContent = String(new Date().getFullYear());

    try {
        const response = await fetch("/api/public-config", { headers: { Accept: "application/json" } });
        publicConfig = await response.json();
        if (!response.ok) throw new Error(publicConfig.error || "Dashboard configuration is unavailable.");
        if (sessionStorage.getItem(ADMIN_TOKEN_KEY)) {
            await loadOrders();
        } else {
            showLogin();
        }
    } catch (error) {
        console.error("Could not initialize the order dashboard:", error);
        statusMessage.textContent = error.message || "Dashboard configuration is unavailable.";
    }
}

loginForm.addEventListener("submit", async event => {
    event.preventDefault();
    loginMessage.textContent = "";
    const submitButton = loginForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    submitButton.textContent = "Signing in…";

    try {
        const response = await fetch(`${publicConfig.supabaseUrl}/auth/v1/token?grant_type=password`, {
            method: "POST",
            headers: {
                apikey: publicConfig.supabaseAnonKey,
                "Content-Type": "application/json",
                Accept: "application/json"
            },
            body: JSON.stringify({
                email: loginForm.elements.email.value.trim(),
                password: loginForm.elements.password.value
            })
        });
        const result = await response.json();
        if (!response.ok || !result.access_token) {
            throw new Error(result.msg || result.error_description || "Email or password was not accepted.");
        }
        sessionStorage.setItem(ADMIN_TOKEN_KEY, result.access_token);
        loginForm.reset();
        await loadOrders();
    } catch (error) {
        console.error("Administrator sign-in failed:", error);
        loginMessage.textContent = error.message || "Sign-in failed. Please try again.";
    } finally {
        submitButton.disabled = false;
        submitButton.textContent = "Sign in";
    }
});

document.getElementById("admin-sign-out").addEventListener("click", () => {
    sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    showLogin("You have signed out.");
});
document.getElementById("admin-refresh").addEventListener("click", loadOrders);
initializeDashboard();

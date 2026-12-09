"use strict";

const resultTitle = document.getElementById("checkout-result-title");
const resultMessage = document.getElementById("checkout-result-message");
const resultDetails = document.getElementById("checkout-result-details");
const orderReference = document.getElementById("checkout-order-reference");
const orderTotal = document.getElementById("checkout-order-total");
const sessionId = new URLSearchParams(window.location.search).get("session_id") || "";

function showFailure(message) {
    resultTitle.textContent = "We couldn't confirm the order yet";
    resultMessage.textContent = message;
}

function formatAmount(amountInCents, currency) {
    return new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: currency.toUpperCase()
    }).format(amountInCents / 100);
}

async function confirmPayment() {
    if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId)) {
        showFailure("This page is missing a valid Stripe checkout reference. Check your email or contact the store before trying to pay again.");
        return;
    }

    for (let attempt = 0; attempt < 15; attempt += 1) {
        try {
            const response = await fetch(`/api/order-status?session_id=${encodeURIComponent(sessionId)}`, {
                headers: { Accept: "application/json" },
                cache: "no-store"
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || "Order status is temporarily unavailable.");

            if (result.status === "paid") {
                resultTitle.textContent = "Payment confirmed — thank you";
                resultMessage.textContent = "Your order is recorded. You can use the reference below when contacting the store.";
                orderReference.textContent = result.reference;
                orderTotal.textContent = formatAmount(result.total, result.currency);
                resultDetails.hidden = false;
                try {
                    localStorage.removeItem("shop-store-cart-v1");
                } catch (error) {
                    console.warn("Could not clear the local cart after payment:", error);
                }
                return;
            }
            if (result.status === "expired") {
                showFailure("This checkout expired without a confirmed payment. Your cart has not been cleared.");
                return;
            }
            resultMessage.textContent = "Payment is being confirmed. This page will check again automatically.";
        } catch (error) {
            console.error("Could not verify the order status:", error);
            showFailure(error.message || "Order status is temporarily unavailable. Please contact the store before retrying payment.");
            return;
        }

        await new Promise(resolve => window.setTimeout(resolve, 2000));
    }

    showFailure("Payment confirmation is taking longer than usual. Do not pay again yet; contact the store with your Stripe receipt.");
}

const year = document.getElementById("current-year");
if (year) year.textContent = String(new Date().getFullYear());
confirmPayment();

# Shop Store

A lightweight storefront built with semantic HTML, CSS, and browser JavaScript. The product catalog is requested from the existing `GET http://localhost:3000/api/products` endpoint; the cart is saved in this browser with `localStorage`.

## Run locally

1. Start the existing product API on `http://localhost:3000`.
2. Serve this folder over HTTP with a local static-file server (for example, VS Code Live Server).
3. Open `interface.html` from that local server.

The API should return a JSON array of products with `id`, `name`, `price`, and `stock`. The storefront also uses `description`, `categoryName`, `categoryId`, and `image` when available. Relative image paths are resolved against the API host.

If the API is unavailable, the catalog shows four explicitly labeled visual sample cards using the local PlayStation 5 image. Their copy is illustrative only; they are not live listings and cannot be purchased.

`yourproducts.html` displays the same browser-persisted shopping bag. Checkout validates customer details locally for review only; this project has no order or payment endpoint, so it does not submit orders or collect payments.

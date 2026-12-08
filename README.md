# Shop Store

A lightweight storefront built with semantic HTML, CSS, and browser JavaScript. The catalog first requests products from the existing `GET http://localhost:3000/api/products` endpoint. If that service is unavailable or empty, it loads live PC game deals from CheapShark's public API. The cart for local shop products is saved in this browser with `localStorage`.

## Run locally

1. Start the existing product API on `http://localhost:3000`.
2. Serve this folder over HTTP with a local static-file server (for example, VS Code Live Server).
3. Open `interface.html` from that local server.

The API should return a JSON array of products with `id`, `name`, `price`, and `stock`. The storefront also uses `description`, `categoryName`, `categoryId`, and `image` when available. Relative image paths are resolved against the API host.

CheapShark's public API provides current PC game offer titles, sale prices, retailer links, and game images without an API key. The retailer directory is loaded separately, so deals can still display if that directory is unavailable. Live offers open on the retailer's site; Shop Store does not process those purchases. Prices and availability can change. See the [CheapShark API documentation](https://apidocs.cheapshark.com/).

If both the local catalog and public game deals are unavailable, the catalog shows four explicitly labeled visual sample cards using the local PlayStation 5 image. Their copy is illustrative only; they are not live listings and cannot be purchased.

`yourproducts.html` displays the same browser-persisted shopping bag. Checkout validates customer details locally for review only; this project has no order or payment endpoint, so it does not submit orders or collect payments.

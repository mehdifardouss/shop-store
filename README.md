# Shop Store

A lightweight storefront built with semantic HTML, CSS, and browser JavaScript. It has a Steam game offers page (`interface.html`), a separate computers and accessories catalog (`pc-store.html`), and a shared local shopping bag (`yourproducts.html`).

## Run locally

1. Start the existing product API on `http://localhost:3000`.
2. Serve this folder over HTTP with a local static-file server (for example, VS Code Live Server).
3. Open `interface.html` for Steam game offers or `pc-store.html` for computers and accessories.

The existing API should return a JSON array of products with `id`, `name`, `price`, and `stock`. The storefront also uses `description`, `categoryName`, `categoryId`, and `image` when available. Relative image paths are resolved against the API host. The hardware page requests the Electronics category with `?categoryId=2`.

The games page falls back to CheapShark's public API for Steam game offer titles, prices, images, and review data. Its Steam links open the corresponding store listing. Prices and availability can change, and adding a game to the bag does not grant a game license. See the [CheapShark API documentation](https://apidocs.cheapshark.com/).

If the local electronics endpoint is unavailable or empty, the hardware page falls back to sample listings from DummyJSON. These are development examples, not real inventory, and include laptops, tablets, and selected audio accessories (not consoles). See the [DummyJSON products documentation](https://dummyjson.com/docs/products).

If both the local catalog and public game deals are unavailable, the games catalog shows four explicitly labeled visual sample cards using the local PlayStation 5 image. They are illustrative only and cannot be added to the bag.

The shopping bag is shared between pages and persisted in this browser with `localStorage`. Checkout validates the entered details in the browser, then saves only a demo order summary (item names, quantities, and total) locally. Contact details are not saved or sent. There is no order backend or payment gateway: no payment, stock reservation, or shipping takes place. Sample API data must not be treated as purchasable inventory.

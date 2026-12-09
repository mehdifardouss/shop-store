# Shop Store

Shop Store is a static HTML, CSS, and JavaScript storefront with Vercel serverless API routes, Supabase inventory and order storage, and Stripe Checkout.

- `interface.html` shows external Steam game offers.
- `pc-store.html` is the hardware catalog.
- `yourproducts.html` is the shared browser-persisted cart.
- `admin.html` is the protected order dashboard.

Steam offers are external listings and cannot be purchased through Shop Store. Checkout accepts only active products in the verified Supabase inventory; public sample APIs and offline preview cards are never purchasable. An order is shown as successful only after Stripe confirms payment and the signed webhook records it.

## Product catalog and existing API

The original local product API is `http://localhost:3000/api/products`. The storefront uses it when opened through the supported local static-preview ports (`5501` or `8765`); on Vercel it requests the same-origin `/api/products` serverless route, which reads the configured Supabase inventory.

The inventory importer defaults to the existing API's hardware category:

```powershell
$env:SUPABASE_URL = "https://YOUR_PROJECT.supabase.co"
$env:SUPABASE_SERVICE_ROLE_KEY = "YOUR_SERVICE_ROLE_KEY"
$env:PRODUCTS_SOURCE_URL = "http://localhost:3000/api/products?categoryId=2"
node scripts/import-products.js
```

Start the existing product API before importing. The importer validates the source, copies local product images into the public `product-images` bucket, and imports products and stock. Re-importing updates stock from the source; do not re-import after sales unless resetting inventory is intended. Add consoles and accessories to the real source catalog before importing them.

## Local development

1. Install Node.js 20 or later.
2. Copy `.env.example` to `.env.local` and configure the required Vercel environment variables.
3. Apply [`supabase/schema.sql`](supabase/schema.sql) in the Supabase SQL Editor.
4. Configure the Stripe shipping rate, allowed countries, optional automatic tax, and webhook endpoint.
5. Link this folder to your Vercel project with `vercel link`, then run `vercel dev --listen 3001`. The existing product API can stay on port 3000.
6. Visit `http://localhost:3001/pc-store.html` or `http://localhost:3001/admin.html`.

The secure checkout and order dashboard require the environment variables listed in `.env.example`. The application deliberately reports when services are unavailable rather than recording a pretend order.

## Supabase setup

1. Create a Supabase project and run `supabase/schema.sql`.
2. Configure the project URL, anon key, and service-role key in Vercel. Never expose the service-role key in browser code or commit it.
3. In Supabase Auth, create administrator users for the exact email addresses configured in `ADMIN_EMAILS`, disable public sign-ups, and require MFA for administrator accounts.
4. Import the verified hardware inventory using the command above.

## Stripe setup

1. Configure a shipping rate in Stripe and set its ID as `STRIPE_SHIPPING_RATE_ID`.
2. Set `ALLOWED_SHIPPING_COUNTRIES` to comma-separated ISO 3166-1 alpha-2 codes for the countries the shop actually serves.
3. Configure and enable Stripe Tax before setting `STRIPE_AUTOMATIC_TAX_ENABLED=true`; otherwise leave it `false` and verify the shop's tax obligations separately.
4. Add a Stripe webhook for `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, and `checkout.session.expired`, pointing to `https://YOUR_DOMAIN/api/stripe-webhook`. Store its signing secret as `STRIPE_WEBHOOK_SECRET`.
5. Use Stripe test keys first. Switch to live keys only when products, prices, shipping, taxes, customer support, privacy, and refund policies are ready.

Checkout prices come from Supabase, not from browser cart values. Inventory is reserved in a database transaction before creating a Stripe session and returned on session failure or expiry. The server verifies webhook signatures before marking an order paid. Stripe handles card details; customer and shipping details are stored in the protected order database for fulfillment.

## Deploy to Vercel

Import `mehdifardouss/shop-store` in Vercel. Set the variables from `.env.example` for Preview and Production as appropriate, set `SITE_URL` to the canonical HTTPS deployment domain, and deploy. After assigning the domain, update the Stripe webhook URL and verify it with a Stripe test payment before enabling live checkout.

Manage Vercel environment variables in its dashboard (or with `vercel env add`); keep secret keys out of Git and chat. The schema enables row-level security and denies browser access to orders and inventory. The admin API verifies a Supabase Auth access token and checks its email against the server-only `ADMIN_EMAILS` allowlist on every request.

## Validation

```powershell
node --test tests/*.test.js
node --check shop.js
node --check admin.js
node --check checkout-success.js
```

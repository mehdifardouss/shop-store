# Shop Store

Static HTML/CSS/JavaScript storefront with Vercel serverless API routes, Supabase inventory and order storage, and Stripe Checkout. `interface.html` lists external Steam game offers; `pc-store.html` is the store's hardware catalog; `yourproducts.html` is the shared browser-persisted cart; `admin.html` is the protected order dashboard.

Steam offers are external listings and cannot be purchased through Shop Store. Checkout accepts only active products in the verified Supabase inventory; public sample APIs and offline preview cards are never purchasable. Order success is shown only after Stripe confirms payment and the signed webhook records the order.

## Local development

1. Install Node.js 20 or later.
2. Copy `.env.example` to `.env.local` and configure the required Vercel environment variables.
3. Apply [`supabase/schema.sql`](supabase/schema.sql) in the Supabase SQL Editor.
4. Configure the Stripe shipping rate, allowed countries, optional automatic tax, and webhook endpoint.
5. Link this folder to your Vercel project with `vercel link`, then run `vercel dev --listen 3001` (the existing product API can stay on port 3000).
6. Visit `http://localhost:3001/pc-store.html` and `http://localhost:3001/admin.html`.

The secure checkout and order dashboard require the environment variables listed in `.env.example`. The application deliberately returns an unavailable message rather than recording a pretend order when services are not configured.

## Supabase setup

1. Create a Supabase project and run `supabase/schema.sql`.
2. Copy the project URL, anon key, and service-role key into the Vercel environment configuration. Never expose the service-role key in browser code or commit it.
3. In Supabase Auth, create administrator users for the exact email addresses configured in `ADMIN_EMAILS`. Disable public sign-ups.
   Require MFA for administrator accounts in Supabase Auth.
4. Import the verified hardware inventory once:

   ```powershell
   $env:SUPABASE_URL = "https://YOUR_PROJECT.supabase.co"
   $env:SUPABASE_SERVICE_ROLE_KEY = "YOUR_SERVICE_ROLE_KEY"
   $env:PRODUCTS_SOURCE_URL = "http://localhost:3000/api/products?categoryId=2"
   node scripts/import-products.js
   ```

   Start the existing product API first. The importer validates the source, copies local product images into the public `product-images` bucket, and imports products and stock. Re-importing updates stock from the source; do not re-import after sales unless resetting inventory is intended. Add consoles and accessories to the real source catalog before import.

## Stripe setup

1. Configure a shipping rate in Stripe and set its ID as `STRIPE_SHIPPING_RATE_ID`.
2. Set `ALLOWED_SHIPPING_COUNTRIES` to comma-separated ISO 3166-1 alpha-2 codes actually served by the shop.
3. Configure and enable Stripe Tax before setting `STRIPE_AUTOMATIC_TAX_ENABLED=true`; otherwise use `false` and verify the shop's tax obligations separately.
4. Add a Stripe webhook for `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, and `checkout.session.expired`, pointing to `https://YOUR_DOMAIN/api/stripe-webhook`. Store the endpoint signing secret as `STRIPE_WEBHOOK_SECRET`.
5. Use Stripe test keys first. Switch to live keys and live shipping configuration only when the products, prices, shipping, taxes, customer support, privacy, and refund policies are ready.

Checkout prices come from Supabase, not from browser cart values. Inventory is locked and reserved in a database transaction before creating a Stripe session, and is returned on session failure or expiry. The server verifies Stripe webhook signatures before marking an order paid. Payment card details are handled by Stripe; customer and shipping details are stored in the protected order database for fulfillment.

## Deploy to Vercel

Push the branch to GitHub and import `mehdifardouss/shop-store` in Vercel. Set all variables from `.env.example` for Preview and Production as appropriate, set `SITE_URL` to the canonical HTTPS deployment domain, then deploy. After domain assignment, update the Stripe webhook URL and verify it with a Stripe test payment before enabling live checkout.

Vercel environment variables are managed in the Vercel dashboard (or `vercel env add`); keep secret keys out of Git and chat. The schema enables row-level security and denies browser access to orders and inventory. The admin API verifies a Supabase Auth access token and checks its email against the server-only `ADMIN_EMAILS` allowlist on every request.

## Validation

```powershell
node --test tests/*.test.js
node --check shop.js
node --check admin.js
node --check checkout-success.js
```

# Block & Barbell store (with Bagify Dashboard)

A custom online store that replaces Shopify for $0 a month. It is plain HTML, CSS and a little JavaScript, built ahead of time so pages load instantly, plus one small Cloudflare Worker that opens Stripe or PayPal checkout.

- **Hosting:** Cloudflare Workers free plan (100,000 requests a day; static pages don't count against it). $0.
- **Payments:** Stripe (cards, Apple Pay, Google Pay, Link) and optional PayPal. No monthly fee, only per-sale fees (Stripe US: 2.9% + 30¢).
- **Speed:** Lighthouse mobile scores 100 performance, 100 SEO, 100 best practices, 96 to 100 accessibility.

## What's in the folder

| Path | What it is |
|---|---|
| `bagify-dashboard.html` | **Bagify Dashboard.** Open it in your browser to add, edit, price and remove products, see margins, and track the launch checklist. |
| `src/products.json` | Your products. The dashboard edits this file. Supplier links and costs stay private (they are never published). |
| `src/site.config.json` | Store name, support email, legal name, address, shipping prices and times, pixel IDs. |
| `src/legal/` | Privacy, refund, shipping, terms and contact pages. They fill in your details from `site.config.json`. |
| `src/assets/` | Styles, cart script, font, images. Put product photos in `src/assets/img/`. |
| `build.js` | Turns everything above into the finished site in `dist/`. Run `node build.js`. |
| `worker.js`, `lib/pricing.js` | Checkout server. Prices are always recalculated on the server, so nobody can change a price in their browser. |
| `wrangler.jsonc` | Cloudflare settings. |

## Before you go live (about 1 hour total)

1. **Fill in your details** in `src/site.config.json`: `email`, `legalName`, `businessAddress`, `state`, and set `processingDays` / `shippingDays` to your supplier's real times. (US law requires shipping within the time you promise.)
2. **Add your real products** with `bagify-dashboard.html`: real photos (square, about 1200×1200 JPG or WebP), specs, supplier link and your cost. The dashboard warns you if margin is under 30%.
3. **Deploy for free on Cloudflare**
   - Install Node.js (nodejs.org, LTS) if you don't have it.
   - In this folder run: `npm install`, then `npx wrangler login` (opens a browser to sign up or log in to Cloudflare, free), then `npm run deploy`.
   - You get a link like `https://block-and-barbell.<your-name>.workers.dev`. Put it in `site.config.json` as `url`, then run `npm run deploy` again (this fixes SEO links and the sitemap).
4. **Connect Stripe**
   - Create an account at stripe.com. Stay in **test mode** first.
   - Dashboard → Developers → API keys → copy the **Secret key** (`sk_test_...`).
   - Run `npx wrangler secret put STRIPE_SECRET_KEY` and paste it.
   - On your store, buy something with card `4242 4242 4242 4242`, any future date, any CVC. You should land on the thank-you page and see the order in Stripe with the shipping address.
   - In Stripe → Settings → Payment methods, turn on Apple Pay, Google Pay and Link. In Settings → Emails, turn on receipts for customers and "successful payments" emails for yourself.
   - **Sales tax (Stripe Tax):** in Stripe → Tax, add your origin address and a registration for each state where you're registered to collect tax (Indiana first, once you have your Indiana Retail Merchant Certificate). Then add a Cloudflare variable `STRIPE_AUTOMATIC_TAX` = `true`. Checkout then adds the right tax to each order. Cost: 0.5% of orders in registered states only.
   - When the test works, activate your Stripe account, copy the **live** secret key (`sk_live_...`) and run the `secret put` command again with it.
5. **Optional extras** (all free to start)
   - **PayPal:** create a business app at developer.paypal.com. Put the **client ID** in `site.config.json` → `paypalClientId`, then run `npx wrangler secret put PAYPAL_CLIENT_ID`, `npx wrangler secret put PAYPAL_SECRET`, and `npx wrangler secret put PAYPAL_ENV` (type `live` when you're ready, leave it out for sandbox testing).
   - **Email signups (Klaviyo free plan):** set `emailSignup` to `true`, then add secrets `KLAVIYO_PUBLIC_KEY` (your 6-character site ID) and `KLAVIYO_LIST_ID`.
   - **Ad pixels:** paste your Meta pixel ID or TikTok pixel ID into `metaPixelId` / `tiktokPixelId`. They load after the page, so they never slow it down. ViewContent, AddToCart, InitiateCheckout and Purchase are tracked automatically.
   - **Custom domain** (about $10 a year): buy it in Cloudflare → Domain Registration, then add it under your Worker → Settings → Domains.

## When an order comes in

1. Stripe (or PayPal) emails you. The order shows the items, color, and the customer's shipping address.
2. Order the same item from your supplier using the customer's address.
3. When the supplier gives you tracking, email it to the customer (a Stripe receipt reply works).

## Making changes

- Edit products in `bagify-dashboard.html`, save `products.json` into `src/`, then `npm run deploy`.
- Preview locally with `npm run dev` and open http://localhost:8787.
- Store-wide text (announcement bar, tagline, free shipping amount) lives in `site.config.json`.

## Notes

- No fake reviews, fake countdowns or fake "only 2 left" banners. They break FTC rules and get ad accounts banned. Add real reviews once customers send them.
- The legal pages are solid templates, not legal advice. Sales tax: check your state's rules for collecting it.
- Brand name "Block & Barbell" is a placeholder. Search the USPTO trademark database before you invest in it.

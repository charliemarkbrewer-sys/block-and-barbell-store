// Cloudflare Worker: serves the static store from ./dist and handles checkout APIs.
// Secrets (set in the Cloudflare dashboard or with `npx wrangler secret put NAME`):
//   STRIPE_SECRET_KEY            sk_test_... or sk_live_...
//   PAYPAL_CLIENT_ID, PAYPAL_SECRET   from developer.paypal.com
//   PAYPAL_ENV                   "sandbox" (default) or "live"
//   KLAVIYO_PUBLIC_KEY, KLAVIYO_LIST_ID   optional, for email signups
//   STRIPE_WEBHOOK_SECRET, CJ_API_KEY, CJ_AUTO_PAY, CJ_LOGISTIC   automatic CJ fulfillment (see lib/fulfill.js)
import { priceCart, CartError } from "./lib/pricing.js";
import { cartToMetadata, handleStripeWebhook } from "./lib/fulfill.js";
import products from "./src/products.json" with { type: "json" };

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

async function loadStore(env, request) {
  const base = new URL(request.url).origin;
  const [catalog, cfg] = await Promise.all([
    env.ASSETS.fetch(new Request(base + "/catalog.json")).then(r => r.json()),
    env.ASSETS.fetch(new Request(base + "/store-config.json")).then(r => r.json()),
  ]);
  return { catalog, cfg, base };
}

async function readBody(request) {
  if (Number(request.headers.get("content-length") || 0) > 20000) throw new CartError("Request too large.");
  try { return await request.json(); } catch { throw new CartError("Invalid request."); }
}

// ---------- Stripe ----------
async function stripeCheckout(request, env) {
  if (!env.STRIPE_SECRET_KEY) return json({ error: "Card checkout isn't connected yet. The store owner needs to add a Stripe key." }, 501);
  const { items } = await readBody(request);
  const { catalog, cfg, base } = await loadStore(env, request);
  const order = priceCart(items, catalog, cfg);
  const f = new URLSearchParams();
  f.set("mode", "payment");
  f.set("success_url", `${base}/thank-you/?session_id={CHECKOUT_SESSION_ID}&v=${order.total}`);
  f.set("cancel_url", `${base}/checkout/`);
  f.set("shipping_address_collection[allowed_countries][0]", "US");
  f.set("billing_address_collection", "auto");
  f.set("allow_promotion_codes", "true");
  f.set("phone_number_collection[enabled]", "false");
  order.lines.forEach((l, i) => {
    f.set(`line_items[${i}][quantity]`, String(l.qty));
    f.set(`line_items[${i}][price_data][currency]`, cfg.currency || "usd");
    f.set(`line_items[${i}][price_data][unit_amount]`, String(l.unit));
    f.set(`line_items[${i}][price_data][product_data][name]`, l.option ? `${l.name} (${l.option})` : l.name);
    if (!/\.svg$/i.test(l.image)) f.set(`line_items[${i}][price_data][product_data][images][0]`, new URL(l.image, base).href);
    f.set(`line_items[${i}][price_data][product_data][metadata][product_id]`, l.id);
  });
  f.set("shipping_options[0][shipping_rate_data][type]", "fixed_amount");
  f.set("shipping_options[0][shipping_rate_data][fixed_amount][amount]", String(order.shipping));
  f.set("shipping_options[0][shipping_rate_data][fixed_amount][currency]", cfg.currency || "usd");
  f.set("shipping_options[0][shipping_rate_data][display_name]", order.shipping ? "Standard tracked shipping" : "Free tracked shipping");
  // Stripe Tax (0.5% per order, only in states where you're registered). Turn on with the
  // STRIPE_AUTOMATIC_TAX=true variable after adding your state registration in Stripe > Tax.
  if (env.STRIPE_AUTOMATIC_TAX === "true") {
    f.set("automatic_tax[enabled]", "true");
    order.lines.forEach((_, i) => {
      f.set(`line_items[${i}][price_data][tax_behavior]`, "exclusive");
      f.set(`line_items[${i}][price_data][product_data][tax_code]`, "txcd_99999999"); // general tangible goods
    });
    f.set("shipping_options[0][shipping_rate_data][tax_behavior]", "exclusive");
    f.set("shipping_options[0][shipping_rate_data][tax_code]", "txcd_92010001"); // shipping
  }
  for (const [k, v] of Object.entries(cartToMetadata(order.lines))) {
    f.set(`metadata[${k}]`, v);
    f.set(`payment_intent_data[metadata][${k}]`, v);
  }
  f.set("payment_intent_data[metadata][order_summary]", order.lines.map(l => `${l.qty}x ${l.id}${l.option ? " [" + l.option + "]" : ""}`).join(", ").slice(0, 490));
  f.set("metadata[order_summary]", order.lines.map(l => `${l.qty}x ${l.id}${l.option ? " [" + l.option + "]" : ""}`).join(", ").slice(0, 490));
  const r = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST", body: f,
    headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, "content-type": "application/x-www-form-urlencoded" },
  });
  const d = await r.json();
  if (!r.ok) { console.log("stripe error", JSON.stringify(d.error || d)); return json({ error: "Payment page couldn't be opened. Please try again." }, 502); }
  return json({ url: d.url });
}

// ---------- PayPal ----------
const ppBase = env => (env.PAYPAL_ENV === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com");
async function ppToken(env) {
  const r = await fetch(ppBase(env) + "/v1/oauth2/token", {
    method: "POST", body: "grant_type=client_credentials",
    headers: { authorization: "Basic " + btoa(`${env.PAYPAL_CLIENT_ID}:${env.PAYPAL_SECRET}`), "content-type": "application/x-www-form-urlencoded" },
  });
  if (!r.ok) throw new Error("paypal auth failed " + r.status);
  return (await r.json()).access_token;
}
const usd = c => (c / 100).toFixed(2);
async function paypalOrder(request, env) {
  if (!env.PAYPAL_CLIENT_ID || !env.PAYPAL_SECRET) return json({ error: "PayPal isn't connected yet." }, 501);
  const { items } = await readBody(request);
  const { catalog, cfg } = await loadStore(env, request);
  const o = priceCart(items, catalog, cfg);
  const token = await ppToken(env);
  const r = await fetch(ppBase(env) + "/v2/checkout/orders", {
    method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      intent: "CAPTURE",
      purchase_units: [{
        amount: { currency_code: "USD", value: usd(o.total), breakdown: { item_total: { currency_code: "USD", value: usd(o.subtotal) }, shipping: { currency_code: "USD", value: usd(o.shipping) } } },
        items: o.lines.map(l => ({ name: (l.option ? `${l.name} (${l.option})` : l.name).slice(0, 127), sku: l.id, quantity: String(l.qty), unit_amount: { currency_code: "USD", value: usd(l.unit) }, category: "PHYSICAL_GOODS" })),
      }],
      payment_source: { paypal: { experience_context: { shipping_preference: "GET_FROM_FILE", user_action: "PAY_NOW", brand_name: (cfg.name || "Store").slice(0, 127) } } },
    }),
  });
  const d = await r.json();
  if (!r.ok) { console.log("paypal order error", JSON.stringify(d)); return json({ error: "PayPal checkout couldn't start. Please try again." }, 502); }
  return json({ id: d.id });
}
async function paypalCapture(request, env) {
  if (!env.PAYPAL_CLIENT_ID || !env.PAYPAL_SECRET) return json({ error: "PayPal isn't connected yet." }, 501);
  const { orderID } = await readBody(request);
  if (!/^[A-Z0-9]{5,40}$/.test(String(orderID || ""))) throw new CartError("Invalid order.");
  const token = await ppToken(env);
  const r = await fetch(`${ppBase(env)}/v2/checkout/orders/${orderID}/capture`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" } });
  const d = await r.json();
  if (!r.ok || d.status !== "COMPLETED") { console.log("paypal capture error", JSON.stringify(d)); return json({ error: "Your PayPal payment didn't go through. You weren't charged." }, 502); }
  return json({ ok: true, id: d.id });
}

// ---------- Email signup (Klaviyo, optional) ----------
async function subscribe(request, env) {
  const { email } = await readBody(request);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || "")) || email.length > 200) throw new CartError("Please enter a valid email.");
  if (!env.KLAVIYO_PUBLIC_KEY || !env.KLAVIYO_LIST_ID) return json({ error: "Email signup isn't connected yet." }, 501);
  const r = await fetch(`https://a.klaviyo.com/client/subscriptions?company_id=${encodeURIComponent(env.KLAVIYO_PUBLIC_KEY)}`, {
    method: "POST", headers: { revision: "2026-10-15", "content-type": "application/vnd.api+json", accept: "application/vnd.api+json" },
    body: JSON.stringify({ data: { type: "subscription", attributes: { custom_source: "Website footer", profile: { data: { type: "profile", attributes: { email } } } }, relationships: { list: { data: { type: "list", id: env.KLAVIYO_LIST_ID } } } } }),
  });
  if (!r.ok) { console.log("klaviyo error", r.status, await r.text()); return json({ error: "Signup failed. Please try again." }, 502); }
  return json({ ok: true });
}

const routes = { "/api/stripe-checkout": stripeCheckout, "/api/paypal-order": paypalOrder, "/api/paypal-capture": paypalCapture, "/api/subscribe": subscribe };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/stripe-webhook") {
      if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
      try { return await handleStripeWebhook(request, env, products); }
      catch (e) { console.log("webhook error", e && e.stack); return json({ error: "webhook failed" }, 500); }
    }
    const handler = routes[url.pathname];
    if (handler) {
      if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
      const origin = request.headers.get("origin");
      if (origin && origin !== url.origin) return json({ error: "Forbidden" }, 403);
      try { return await handler(request, env); }
      catch (e) { if (e instanceof CartError) return json({ error: e.message }, 400); console.log("api error", e && e.stack); return json({ error: "Something went wrong. Please try again." }, 500); }
    }
    return env.ASSETS.fetch(request);
  },
};

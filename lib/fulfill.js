// Hands-off fulfillment: when Stripe says an order is paid, place the same order
// with CJdropshipping so CJ ships it straight to the buyer.
//
// Setup (all optional until you're ready; nothing happens without them):
//   STRIPE_WEBHOOK_SECRET  whsec_... from Stripe > Developers > Webhooks, endpoint
//                          https://YOUR-STORE/api/stripe-webhook, events:
//                          checkout.session.completed, checkout.session.async_payment_succeeded
//   CJ_API_KEY             from CJdropshipping > My CJ > Authorization > API
//   CJ_AUTO_PAY            "true" = pay CJ from your CJ wallet balance automatically.
//                          Anything else = CJ order is created and waits for you to pay it.
//   CJ_LOGISTIC            CJ shipping method name, default "CJPacket Ordinary"
//
// Each product in src/products.json maps to a CJ variant id ("vid"):
//   "cj": { "vid": "..." }                                 one variant
//   "cj": { "variants": { "Size 7 (men's)": "...", ... } } one vid per option
//   "cj": { ..., "from": "US", "logistic": "USPS+" }        optional per-product overrides

export const CJ_API = "https://developers.cjdropshipping.com/api2.0/v1";
const enc = new TextEncoder();

// ---------- cart <-> Stripe metadata ----------
// Stripe metadata values max 500 chars, max 50 keys. Encode lines as id|option|qty;...
export function cartToMetadata(lines) {
  const s = lines.map(l => [l.id, l.option || "", l.qty].map(v => String(v).replace(/[|;]/g, " ")).join("|")).join(";");
  const out = {};
  for (let i = 0, k = 0; i < s.length; i += 480, k++) out[`cart_${k}`] = s.slice(i, i + 480);
  return out;
}
export function cartFromMetadata(md = {}) {
  let s = "";
  for (let k = 0; md[`cart_${k}`] !== undefined; k++) s += md[`cart_${k}`];
  if (!s) return [];
  return s.split(";").map(x => { const [id, option, qty] = x.split("|"); return { id, option, qty: Number(qty) || 1 }; });
}

// ---------- Stripe webhook signature (HMAC-SHA256, 5 min tolerance) ----------
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
function safeEq(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
export async function verifyStripeSignature(payload, header, secret, now = Date.now()) {
  if (!header || !secret) return false;
  const parts = {};
  const sigs = [];
  for (const kv of header.split(",")) {
    const [k, v] = kv.split("=");
    if (k === "t") parts.t = v;
    if (k === "v1") sigs.push(v);
  }
  const t = Number(parts.t);
  if (!t || !sigs.length || Math.abs(now / 1000 - t) > 300) return false;
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = hex(await crypto.subtle.sign("HMAC", key, enc.encode(`${parts.t}.${payload}`)));
  return sigs.some(s => safeEq(s, expected));
}

// ---------- map paid lines to CJ products ----------
export function mapToCj(lines, products, env = {}) {
  const byId = new Map(products.map(p => [p.id, p]));
  const groups = new Map(); // one CJ order per ship-from country + logistic
  const missing = [];
  for (const l of lines) {
    const p = byId.get(l.id);
    const cj = p && p.cj;
    const vid = cj && ((l.option && cj.variants && cj.variants[l.option]) || cj.vid);
    if (!vid) { missing.push(l.option ? `${l.id} (${l.option})` : l.id); continue; }
    const from = (cj.from || "CN").toUpperCase();
    const logistic = cj.logistic || env.CJ_LOGISTIC || "CJPacket Ordinary";
    const key = `${from}|${logistic}`;
    if (!groups.has(key)) groups.set(key, { from, logistic, products: [] });
    groups.get(key).products.push({ vid, quantity: l.qty, storeLineItemId: `${l.id}${l.option ? ":" + l.option : ""}`.slice(0, 100) });
  }
  return { groups: [...groups.values()], missing };
}

export function shippingFromSession(s) {
  const sd = (s.collected_information && s.collected_information.shipping_details) || s.shipping_details || {};
  const a = sd.address || {};
  const c = s.customer_details || {};
  return {
    name: sd.name || c.name || "",
    line1: a.line1 || "", line2: a.line2 || "", city: a.city || "", state: a.state || "",
    zip: a.postal_code || "", country: a.country || "US",
    email: c.email || "", phone: c.phone || "",
  };
}

const COUNTRY = { US: "United States" };
export function buildCjOrders({ orderNumber, ship, groups, autoPay }) {
  return groups.map((g, i) => ({
    orderNumber: (groups.length > 1 ? `${orderNumber}-${i + 1}` : orderNumber).slice(0, 50),
    shippingCountryCode: ship.country,
    shippingCountry: COUNTRY[ship.country] || ship.country,
    shippingProvince: ship.state,
    shippingCity: ship.city,
    shippingCustomerName: ship.name,
    shippingAddress: ship.line1,
    shippingAddress2: ship.line2 || undefined,
    shippingZip: ship.zip,
    shippingPhone: ship.phone || undefined,
    email: ship.email || undefined,
    logisticName: g.logistic,
    fromCountryCode: g.from,
    payType: autoPay ? 2 : 3,
    remark: "Dropship order. Please do not include invoices or prices in the package.",
    products: g.products,
  }));
}

// ---------- CJ API ----------
const TOKEN_CACHE = "https://cj-token.cache.internal/v1";
export async function cjToken(env) {
  if (env.CJ_ACCESS_TOKEN) return env.CJ_ACCESS_TOKEN;
  const cache = typeof caches !== "undefined" ? caches.default : null;
  if (cache) {
    const hit = await cache.match(TOKEN_CACHE);
    if (hit) return hit.text();
  }
  const r = await fetch(`${CJ_API}/authentication/getAccessToken`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ apiKey: env.CJ_API_KEY }),
  });
  const d = await r.json().catch(() => ({}));
  const token = d && d.data && d.data.accessToken;
  if (!token) throw new Error("CJ auth failed: " + (d.message || r.status));
  if (cache) await cache.put(TOKEN_CACHE, new Response(token, { headers: { "cache-control": "max-age=604800" } }));
  return token;
}

export async function createCjOrder(order, token) {
  const r = await fetch(`${CJ_API}/shopping/order/createOrderV2`, {
    method: "POST", headers: { "content-type": "application/json", "CJ-Access-Token": token, platformToken: "" },
    body: JSON.stringify(order),
  });
  const d = await r.json().catch(() => ({}));
  if (d && d.result === true) return { ok: true, id: d.data && d.data.orderId };
  // A retry of an order CJ already has is a success, not a failure.
  if (/exist|duplicat|repeat/i.test(String(d && d.message))) return { ok: true, duplicate: true };
  return { ok: false, error: `${d.code || r.status} ${d.message || ""}`.trim() };
}

// ---------- the webhook handler ----------
export async function handleStripeWebhook(request, env, products) {
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
  if (!env.STRIPE_WEBHOOK_SECRET) return json({ error: "webhook not configured" }, 501);
  const payload = await request.text();
  if (payload.length > 500000) return json({ error: "too large" }, 413);
  if (!(await verifyStripeSignature(payload, request.headers.get("stripe-signature"), env.STRIPE_WEBHOOK_SECRET))) return json({ error: "bad signature" }, 400);
  const event = JSON.parse(payload);
  const s = event.data && event.data.object;
  if (!["checkout.session.completed", "checkout.session.async_payment_succeeded"].includes(event.type) || !s) return json({ ignored: event.type });
  if (s.payment_status !== "paid") return json({ waiting: s.payment_status });

  const lines = cartFromMetadata(s.metadata);
  const ref = String(s.payment_intent || s.id);
  if (!lines.length) { console.log("fulfill: no cart metadata", ref); return json({ manual: true, reason: "no cart data" }); }
  if (!env.CJ_API_KEY && !env.CJ_ACCESS_TOKEN) { console.log("fulfill: CJ not connected, fulfil manually", ref, JSON.stringify(lines)); return json({ manual: true, reason: "CJ not connected" }); }

  const { groups, missing } = mapToCj(lines, products, env);
  if (missing.length) console.log("fulfill: no CJ variant for", missing.join(", "), "order", ref, "- place these manually");
  if (!groups.length) return json({ manual: true, missing });

  const ship = shippingFromSession(s);
  const orders = buildCjOrders({ orderNumber: "BB-" + ref, ship, groups, autoPay: env.CJ_AUTO_PAY === "true" });
  const token = await cjToken(env);
  const results = [];
  for (const o of orders) {
    const res = await createCjOrder(o, token);
    results.push({ orderNumber: o.orderNumber, ...res });
    if (orders.length > 1) await new Promise(r => setTimeout(r, 1100)); // CJ allows 1 request/second
  }
  const failed = results.filter(r => !r.ok);
  console.log("fulfill:", ref, JSON.stringify(results));
  // A 500 makes Stripe retry for up to 3 days and email you if it keeps failing.
  if (failed.length) return json({ error: "CJ order failed", results }, 500);
  return json({ ok: true, results, missing });
}

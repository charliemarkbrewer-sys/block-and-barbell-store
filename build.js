#!/usr/bin/env node
// Builds the static store into ./dist. No dependencies. Run: node build.js
"use strict";
const fs = require("fs"), path = require("path");
const SRC = path.join(__dirname, "src");
const cfg = JSON.parse(fs.readFileSync(path.join(SRC, "site.config.json"), "utf8"));
const products = JSON.parse(fs.readFileSync(path.join(SRC, "products.json"), "utf8"));
const PREVIEW = process.argv.includes("--preview"); // relative links for offline / artifact previews
const OUT = path.join(__dirname, PREVIEW ? "dist-preview" : "dist");

// ---------- validation ----------
const ids = new Set();
for (const p of products) {
  for (const k of ["id", "slug", "name", "price", "image", "description"]) if (p[k] === undefined || p[k] === "") throw new Error(`Product ${p.id || "?"} is missing "${k}"`);
  if (!Number.isInteger(p.price) || p.price < 50) throw new Error(`Product ${p.id}: price must be whole cents (e.g. 2999 = $29.99)`);
  if (ids.has(p.id)) throw new Error(`Duplicate product id ${p.id}`);
  ids.add(p.id);
}

// ---------- helpers ----------
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = c => "$" + (c / 100).toFixed(2);
const minCss = s => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ").replace(/\s*([{}:;,>])\s*/g, "$1").replace(/;}/g, "}").trim();
const css = minCss(fs.readFileSync(path.join(SRC, "assets/styles.css"), "utf8"));
const year = new Date().getFullYear();
const [pMin, pMax] = String(cfg.processingDays).split("-").map(Number), [sMin, sMax] = String(cfg.shippingDays).split("-").map(Number);
const eta = `${pMin + sMin}-${(pMax || pMin) + (sMax || sMin)}`;
const pays = '<div class="pays" aria-label="Accepted payments"><span>VISA</span><span>MASTERCARD</span><span>AMEX</span><span>APPLE PAY</span><span>G PAY</span>' + (cfg.paypalClientId ? "<span>PAYPAL</span>" : "") + "</div>";
const pixels = () => {
  const m = cfg.metaPixelId, t = cfg.tiktokPixelId; if (!m && !t) return "";
  // Loaded after the page finishes so ads tracking never slows the store down.
  return `<script>addEventListener("load",function(){setTimeout(function(){${m ? `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init',${JSON.stringify(m)});fbq('track','PageView');` : ""}${t ? `!function(w,d,t){w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie"];ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.load=function(e){var n="https://analytics.tiktok.com/i18n/pixel/events.js";ttq._i=ttq._i||{};ttq._i[e]=[];ttq._i[e]._u=n;var a=d.createElement("script");a.async=!0;a.src=n+"?sdkid="+e+"&lib="+t;var s=d.getElementsByTagName("script")[0];s.parentNode.insertBefore(a,s)};ttq.load(${JSON.stringify(t)});ttq.page()}(window,document,"ttq");` : ""}},1500)})</script>`;
};
const abs = p => cfg.url.replace(/\/$/, "") + p;
const pub = p => ({ id: p.id, slug: p.slug, name: p.name, price: p.price, compareAt: p.compareAt || null, image: p.image, options: p.options || [], inStock: p.inStock !== false });

const ICON = {
  truck: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6h11v9H3zM14 9h4l3 3v3h-7z"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/></svg>',
  shield: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/></svg>',
  back: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 10h11a5 5 0 010 10H9"/><path d="M8 6l-4 4 4 4"/></svg>',
  chat: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg>',
  bag: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 8h14l-1 13H6z"/><path d="M9 8V6a3 3 0 016 0v2"/></svg>',
};

function layout({ title, desc, pathname, body, jsonld = [], noindex = false, ogImage = "/assets/img/og.png", nav = "", head = "" }) {
  const t = title ? `${title} | ${cfg.name}` : `${cfg.name} | ${cfg.tagline}`;
  const ld = jsonld.map(j => `<script type="application/ld+json">${JSON.stringify(j).replace(/</g, "\\u003c")}</script>`).join("");
  const cur = n => (nav === n ? ' aria-current="page"' : "");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(t)}</title><meta name="description" content="${esc(desc)}">${noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${abs(pathname)}">`}
<meta name="theme-color" content="#0b0b0c"><link rel="icon" href="/assets/img/favicon.svg" type="image/svg+xml"><link rel="manifest" href="/manifest.webmanifest">
<meta property="og:type" content="website"><meta property="og:site_name" content="${esc(cfg.name)}"><meta property="og:title" content="${esc(t)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${abs(pathname)}"><meta property="og:image" content="${abs(ogImage)}"><meta name="twitter:card" content="summary_large_image">
<link rel="preload" href="/assets/fonts/anton-latin.woff2" as="font" type="font/woff2" crossorigin>
<style>${css}</style>${ld}${head}
<script>window.STORE=${JSON.stringify({ freeMin: cfg.freeShippingMinCents, flat: cfg.flatShippingCents, paypal: cfg.paypalClientId || "" })}</script>
<script src="/assets/app.js" defer></script>${pixels()}</head><body>
<a class="skip" href="#main">Skip to content</a>
${cfg.announcement ? `<div class="ann">${esc(cfg.announcement)}</div>` : ""}
<header class="hdr"><div class="wrap"><a class="logo" href="/" aria-label="${esc(cfg.name)} home">Block <span>&amp;</span> Barbell</a>
<nav class="nav" aria-label="Main"><a href="/shop/"${cur("shop")}>Shop</a><a class="hide-sm" href="/#story">Story</a><a class="hide-sm" href="/contact/"${cur("contact")}>Help</a></nav>
<button class="cartbtn" type="button" data-open-cart>${ICON.bag}<span class="sr">Cart items:</span><span class="count">0</span></button></div></header>
<main id="main">${body}</main>
<footer class="ftr"><div class="wrap"><div class="cols">
<div><a class="logo" href="/">Block <span>&amp;</span> Barbell</a><p class="mut" style="margin-top:10px;max-width:36ch">${esc(cfg.tagline)}</p>${cfg.emailSignup ? `<form class="nl" id="nl"><label class="sr" for="nl-e">Email</label><input id="nl-e" type="email" name="email" placeholder="Email for drops and deals" autocomplete="email" required><button class="btn" type="submit">Join</button></form><div class="nl-msg" id="nl-msg" role="status" aria-live="polite"></div>` : ""}</div>
<div><h2 class="fh">Shop</h2><ul><li><a href="/shop/">All gear</a></li>${products.filter(p=>p.featured).slice(0,3).map(p => `<li><a href="/products/${p.slug}/">${esc(p.name)}</a></li>`).join("")}</ul></div>
<div><h2 class="fh">Help</h2><ul><li><a href="/contact/">Contact</a></li><li><a href="/shipping-policy/">Shipping</a></li><li><a href="/refund-policy/">Returns &amp; refunds</a></li><li><a href="/privacy-policy/">Privacy</a></li><li><a href="/terms/">Terms</a></li></ul></div>
</div><div class="fine"><span>&copy; ${year} ${esc(cfg.name)}. All rights reserved.</span><span>Secure checkout by Stripe${cfg.paypalClientId ? " &amp; PayPal" : ""}</span></div></div></footer>
<div class="scrim" data-close-cart></div>
<aside class="drawer" id="drawer" inert role="dialog" aria-modal="true" aria-label="Cart"><header><h2>Your cart</h2><button class="x" type="button" data-close-cart aria-label="Close cart">&times;</button></header>
<div class="lines"></div><footer hidden><div class="mut" style="font-size:.88rem" data-shipmsg></div><div class="ship-bar"><i></i></div>
<div class="upsell" data-upsell hidden></div><div class="row tot"><span>Subtotal</span><span data-sub>$0.00</span></div><a class="btn block" href="/checkout/">Secure checkout</a>${pays}<p class="mut" style="font-size:.8rem;text-align:center;margin:10px 0 0">Shipping: ${money(cfg.flatShippingCents)}, or free over $${cfg.freeShippingMinCents / 100}.</p></footer></aside>
</body></html>`;
}

function card(p, eager = false) {
  const off = p.compareAt > p.price ? Math.round((1 - p.price / p.compareAt) * 100) : 0;
  return `<article class="card"><a class="img" href="/products/${p.slug}/"><img src="${p.image}" alt="${esc(p.name)}" width="800" height="800" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">${p.badge ? `<span class="badge">${esc(p.badge)}</span>` : ""}${off ? `<span class="badge sale">-${off}%</span>` : ""}</a>
<div class="body"><span class="cat">${esc(p.category || "")}</span><h2 class="ct"><a href="/products/${p.slug}/">${esc(p.name)}</a></h2><p class="mut" style="margin:0 0 8px;font-size:.92rem">${esc(p.tagline || "")}</p>
<div class="price">${money(p.price)}${off ? `<s>${money(p.compareAt)}</s>` : ""}</div>
${p.inStock === false ? '<button class="btn" disabled>Sold out</button>' : p.options && p.options.length ? `<a class="btn" href="/products/${p.slug}/">Choose options</a>` : `<button class="btn" type="button" data-add="${p.id}">Add to cart</button>`}</div></article>`;
}

const props = `<div class="props">
<div class="prop">${ICON.truck}<b>Free shipping $${cfg.freeShippingMinCents / 100}+</b><p>Tracked US delivery on every order.</p></div>
<div class="prop">${ICON.back}<b>${cfg.returnDays}-day returns</b><p>Not feeling it? Send it back.</p></div>
<div class="prop">${ICON.shield}<b>Secure checkout</b><p>Pay with card, Apple Pay, Google Pay${cfg.paypalClientId ? ", or PayPal" : ""}.</p></div>
<div class="prop">${ICON.chat}<b>Real support</b><p>Message us and get a reply within one business day.</p></div></div>`;

const orgLd = { "@context": "https://schema.org", "@type": "Organization", name: cfg.name, url: cfg.url, logo: abs("/assets/img/favicon.svg"), email: cfg.email };
const pages = [];
const page = (pathname, html) => pages.push([pathname, html]);

const homeFaq = [
  ["How long does shipping take?", `Orders ship in ${cfg.processingDays} business days and usually arrive in ${cfg.shippingDays} business days. You'll get a tracking number by email as soon as your order ships.`],
  ["How much is shipping?", `Shipping is ${money(cfg.flatShippingCents)} anywhere in the US, and free on orders over $${cfg.freeShippingMinCents / 100}.`],
  ["What if I don't like it?", `Return unused items within ${cfg.returnDays} days of delivery for a refund. See our refund policy for details.`],
  ["How can I pay?", "All major cards, Apple Pay and Google Pay through Stripe" + (cfg.paypalClientId ? ", plus PayPal." : ".") + " We never see or store your card number."],
];
// ---------- home ----------
const feat = products.filter(p => p.featured);
const tapeTxt = "Ball out at home &bull; Rack it up &bull; No days off &bull; Built for the block &bull; ";
page("/", layout({
  desc: `${cfg.tagline} Shop hoops, gym bags, and home workout gear with free US shipping over $${cfg.freeShippingMinCents / 100}.`,
  pathname: "/", jsonld: [orgLd, { "@context": "https://schema.org", "@type": "WebSite", name: cfg.name, url: cfg.url }, { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: homeFaq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }],
  body: `<section class="hero"><div class="wrap"><div><p class="volt" style="font-weight:800;letter-spacing:.12em;text-transform:uppercase;font-size:.85rem;margin-bottom:14px">New season drop</p>
<h1>Ball out.<br><span class="v">Rack up.</span><br><span class="o">Repeat.</span></h1>
<p class="lead">${esc(cfg.tagline)} Gear that makes the grind feel like a highlight reel.</p>
<div class="ctas"><a class="btn" href="/shop/">Shop the drop</a><a class="btn alt" href="#story">Our story</a></div></div>
<div class="art"><img src="${feat[0] ? feat[0].image : products[0].image}" alt="${esc((feat[0] || products[0]).name)}" width="800" height="800" fetchpriority="high"></div></div></section>
<div class="tapewrap" aria-hidden="true"><div class="tape"><div>${tapeTxt.repeat(6)}</div></div></div>
<section class="sec"><div class="wrap"><div class="sec-h"><div><h2>The starting lineup</h2><p class="mut">Our most-wanted gear, ready to ship.</p></div><a class="btn alt" href="/shop/">View all</a></div>
<div class="grid">${feat.map(p => card(p)).join("")}</div></div></section>
<section class="sec" style="padding-top:0"><div class="wrap">${props}</div></section>
<section class="band sec" id="story"><div class="wrap"><p class="big">From the <em>blacktop</em> to the bedroom.</p>
<div><p>We grew up on park courts and garage gyms. ${esc(cfg.name)} makes the stuff that keeps you moving when you can't get to either: small, tough, good-looking gear for tight spaces and big goals.</p><p>No fluff. No overpriced logos. Just gear that earns its spot in your room.</p><a class="btn" style="background:#0b0b0c;color:var(--tx)" href="/shop/">Get yours</a></div></div></section>
<section class="sec"><div class="wrap faq"><h2>Good questions</h2>${homeFaq.map(([q, a]) => `<details><summary>${esc(q)}</summary><div>${esc(a)}</div></details>`).join("")}</div></section>`,
}));

// ---------- shop + category pages ----------
const catSlug = c => String(c || "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const CAT_INTRO = {
  "Home Court": "Hoops, balls and handles for the court you've got: your room, your hallway, your driveway.",
  "Home Gym": "Compact training gear that turns any floor into a workout spot and packs away when you're done.",
  "Gym Bag": "Small upgrades that ride in your bag and make every session smoother.",
  "Training": "Drills and tools that build the skills and strength the scoreboard can't see.",
  "Conditioning": "Get your wind up. Simple gear for cardio that actually hits.",
  "Gear": "Finishing pieces for the fit and the grind.",
};
const cats = [...new Set(products.map(p => p.category).filter(Boolean))];
const chips = active => `<nav class="chips" aria-label="Categories"><a href="/shop/"${active ? "" : ' aria-current="page"'}>All</a>${cats.map(c => `<a href="/shop/${catSlug(c)}/"${c === active ? ' aria-current="page"' : ""}>${esc(c)}</a>`).join("")}</nav>`;
const listLd = list => ({ "@context": "https://schema.org", "@type": "ItemList", itemListElement: list.map((p, i) => ({ "@type": "ListItem", position: i + 1, url: abs(`/products/${p.slug}/`), name: p.name })) });
page("/shop/", layout({
  title: "Shop all gear", nav: "shop", pathname: "/shop/",
  desc: `Shop every ${cfg.name} product: home court hoops, magnetic gym bags, push-up boards and more.`,
  jsonld: [listLd(products)],
  body: `<section class="sec"><div class="wrap"><h1 style="font-size:clamp(2.4rem,6vw,4rem)">Shop all</h1><p class="mut" style="margin-bottom:18px">${products.length} products. Free US shipping over $${cfg.freeShippingMinCents / 100}.</p>${chips("")}
<div class="grid">${products.map((p, i) => card(p, i < 2)).join("")}</div></div></section>`,
}));
for (const c of cats) {
  const list = products.filter(p => p.category === c);
  const intro = CAT_INTRO[c] || `Shop ${c.toLowerCase()} gear from ${cfg.name}.`;
  page(`/shop/${catSlug(c)}/`, layout({
    title: `${c} gear`, nav: "shop", pathname: `/shop/${catSlug(c)}/`,
    desc: `${intro} ${list.length} ${list.length === 1 ? "product" : "products"}, free US shipping over $${cfg.freeShippingMinCents / 100}.`.slice(0, 160),
    jsonld: [listLd(list), { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Shop", item: abs("/shop/") }, { "@type": "ListItem", position: 2, name: c, item: abs(`/shop/${catSlug(c)}/`) }] }],
    body: `<section class="sec"><div class="wrap"><nav class="crumbs" aria-label="Breadcrumb" style="padding-top:0;margin-bottom:10px"><a href="/">Home</a> / <a href="/shop/">Shop</a> / <span aria-current="page">${esc(c)}</span></nav><h1 style="font-size:clamp(2.4rem,6vw,4rem)">${esc(c)}</h1><p class="mut" style="margin-bottom:18px">${esc(intro)}</p>${chips(c)}
<div class="grid">${list.map((p, i) => card(p, i < 2)).join("")}</div></div></section>`,
  }));
}

// ---------- product pages ----------
for (const p of products) {
  const off = p.compareAt > p.price ? Math.round((1 - p.price / p.compareAt) * 100) : 0;
  // Same category first, then the next products in the list, so every page links to different items.
  const idx = products.indexOf(p);
  const others = products.slice(idx + 1).concat(products.slice(0, idx)).filter(x => x.inStock !== false);
  const related = others.filter(x => x.category === p.category).concat(others.filter(x => x.category !== p.category)).slice(0, 3);
  const specs = Object.entries(p.specs || {});
  const ld = {
    "@context": "https://schema.org", "@type": "Product", name: p.name, description: p.description, image: abs(p.image), sku: p.id, brand: { "@type": "Brand", name: cfg.name },
    offers: { "@type": "Offer", url: abs(`/products/${p.slug}/`), priceCurrency: "USD", price: (p.price / 100).toFixed(2), availability: p.inStock === false ? "https://schema.org/OutOfStock" : "https://schema.org/InStock", itemCondition: "https://schema.org/NewCondition",
      shippingDetails: { "@type": "OfferShippingDetails", shippingDestination: { "@type": "DefinedRegion", addressCountry: "US" } },
      hasMerchantReturnPolicy: { "@type": "MerchantReturnPolicy", applicableCountry: "US", returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow", merchantReturnDays: cfg.returnDays } },
  };
  const crumbLd = { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Shop", item: abs("/shop/") }, ...(p.category ? [{ "@type": "ListItem", position: 2, name: p.category, item: abs(`/shop/${catSlug(p.category)}/`) }] : []), { "@type": "ListItem", position: p.category ? 3 : 2, name: p.name, item: abs(`/products/${p.slug}/`) }] };
  page(`/products/${p.slug}/`, layout({
    title: p.name, pathname: `/products/${p.slug}/`, desc: `${p.tagline || ""} ${p.description}`.trim().slice(0, 158), jsonld: [ld, crumbLd], ogImage: p.ogImage || "/assets/img/og.png", nav: "shop", head: `<script>window.PRODUCT=${JSON.stringify({ id: p.id, price: p.price })}</script>`,
    body: `<div class="wrap"><nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/shop/">Shop</a> / ${p.category ? `<a href="/shop/${catSlug(p.category)}/">${esc(p.category)}</a> / ` : ""}<span aria-current="page">${esc(p.name)}</span></nav>
<div class="pdp"><div class="gal"><img src="${p.image}" alt="${esc(p.name)}" width="800" height="800" fetchpriority="high"></div>
<div><span class="cat mut" style="text-transform:uppercase;letter-spacing:.08em;font-size:.8rem">${esc(p.category || "")}</span><h1 style="font-size:clamp(2.2rem,5vw,3.6rem)">${esc(p.name)}</h1>
<p class="mut" style="font-size:1.1rem">${esc(p.tagline || "")}</p>
<div class="price">${money(p.price)}${off ? `<s>${money(p.compareAt)}</s><span class="save">Save ${off}%</span>` : ""}</div>
<p class="ship-line">${p.price >= cfg.freeShippingMinCents ? "Free US shipping included" : `+ ${money(cfg.flatShippingCents)} shipping, or free on orders over $${cfg.freeShippingMinCents / 100}`}</p>
<p class="eta" data-eta="${eta}">Ships in ${cfg.processingDays} business days</p>
<form onsubmit="return false">${p.options && p.options.length ? `<fieldset class="opts"><legend>Color</legend>${p.options.map((o, i) => `<label><input type="radio" name="option" value="${esc(o)}"${i === 0 ? " checked" : ""}><span>${esc(o)}</span></label>`).join("")}</fieldset>` : ""}
<div class="buy"><div class="qty"><button type="button" data-step="-1" aria-label="Decrease quantity">&minus;</button><input name="qty" value="1" inputmode="numeric" aria-label="Quantity"><button type="button" data-step="1" aria-label="Increase quantity">+</button></div>
${p.inStock === false ? '<button class="btn" disabled>Sold out</button>' : `<button class="btn" type="button" data-add="${p.id}">Add to cart &mdash; ${money(p.price)}</button>`}</div>${pays}</form>
<div class="trust"><div><b>Free ship</b>over $${cfg.freeShippingMinCents / 100}</div><div><b>${cfg.returnDays} days</b>to return</div><div><b>Secure</b>checkout</div></div>
<p>${esc(p.description)}</p><ul class="ticks">${(p.bullets || []).map(b => `<li>${esc(b)}</li>`).join("")}</ul>
${specs.length ? `<details open><summary>Specs</summary><div><table class="specs">${specs.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join("")}</table></div></details>` : ""}
<details><summary>Shipping</summary><div>Orders ship in ${cfg.processingDays} business days and usually arrive in ${cfg.shippingDays} business days with tracking. Free US shipping on orders over $${cfg.freeShippingMinCents / 100}. <a href="/shipping-policy/">Full shipping policy</a>.</div></details>
<details><summary>Returns</summary><div>Return unused items within ${cfg.returnDays} days of delivery. <a href="/refund-policy/">Full refund policy</a>.</div></details>
<details><summary>Questions?</summary><div>Email <a href="mailto:${esc(cfg.email)}">${esc(cfg.email)}</a> and a real person will reply within one business day.</div></details>
</div></div>
${related.length ? `<section class="sec" style="padding-top:0"><h2>Run it with</h2><div class="grid">${related.map(x => card(x)).join("")}</div></section>` : ""}</div>
${p.inStock === false ? "" : `<div class="mbar"><div><b>${money(p.price)}</b></div><button class="btn" type="button">Add to cart</button></div>`}`,
  }));
}

// ---------- checkout + thank you ----------
const hasPP = !!cfg.paypalClientId;
page("/checkout/", layout({
  title: "Checkout", pathname: "/checkout/", noindex: true, desc: "Secure checkout.",
  body: `<div class="wrap co"><div><h1 style="font-size:clamp(2.2rem,5vw,3.4rem)">Checkout</h1><div id="co-lines" class="box" style="padding-top:4px;padding-bottom:4px"><div class="empty">Loading your cart...</div></div></div>
<div><div class="box" style="position:sticky;top:88px"><h2 style="font-size:1.6rem">Order summary</h2>
<div class="row"><span>Subtotal</span><span data-co-sub>$0.00</span></div><div class="row"><span>Shipping (US)</span><span data-co-ship>-</span></div><div class="row tot"><span>Total</span><span data-co-tot>$0.00</span></div>
<button class="btn block paybtn" id="pay-stripe" type="button">Pay with card</button>
<p class="mut" style="font-size:.82rem;text-align:center;margin:-4px 0 14px">Card, Apple Pay &amp; Google Pay via Stripe</p>
${hasPP ? '<div id="paypal-buttons"></div>' : ""}
<div id="co-msg" class="note" hidden></div>
<p class="mut" style="font-size:.8rem;margin-top:14px">You'll enter your shipping address on the secure payment page. By placing an order you agree to our <a href="/terms/">terms</a> and <a href="/refund-policy/">refund policy</a>.</p></div></div></div>`,
}));
page("/thank-you/", layout({
  title: "Order confirmed", pathname: "/thank-you/", noindex: true, desc: "Thanks for your order.",
  body: `<div class="wrap prose" style="text-align:center;margin:0 auto"><h1>You're <span class="volt">in the game.</span></h1><p>Thanks for your order. A receipt is on its way to your email. We'll email tracking as soon as your gear ships, usually within ${cfg.processingDays} business days, and most orders arrive ${cfg.shippingDays} business days after that.</p><p class="mut">Questions? Email <a href="mailto:${esc(cfg.email)}">${esc(cfg.email)}</a>.</p><a class="btn" href="/shop/">Keep shopping</a></div>`,
}));
page("/404.html", layout({
  title: "Page not found", pathname: "/404.html", noindex: true, desc: "Page not found.",
  body: `<div class="wrap prose" style="text-align:center;margin:0 auto"><h1>Air <span class="o" style="color:var(--fire)">ball.</span></h1><p>That page doesn't exist. Let's get you back on the court.</p><a class="btn" href="/shop/">Shop gear</a></div>`,
}));

// ---------- legal + contact ----------
const legalDir = path.join(SRC, "legal");
for (const f of fs.readdirSync(legalDir).filter(f => f.endsWith(".html"))) {
  let raw = fs.readFileSync(path.join(legalDir, f), "utf8");
  const m = raw.match(/^<!--\s*title:\s*(.+?)\s*\|\s*desc:\s*(.+?)\s*-->/);
  raw = raw.replace(/\{\{(\w+)\}\}/g, (_, k) => (k === "freeShipping" ? "$" + cfg.freeShippingMinCents / 100 : k === "flatShipping" ? money(cfg.flatShippingCents) : k === "updated" ? new Date().toISOString().slice(0, 10) : esc(cfg[k] ?? `{{${k}}}`)));
  const slug = f.replace(/\.html$/, "");
  page(`/${slug}/`, layout({ title: m ? m[1] : slug, desc: m ? m[2] : cfg.tagline, pathname: `/${slug}/`, nav: slug === "contact" ? "contact" : "", body: `<div class="wrap"><article class="prose">${raw}</article></div>` }));
}

// ---------- write ----------
fs.rmSync(OUT, { recursive: true, force: true });
const cp = (a, b) => fs.cpSync(a, b, { recursive: true });
cp(path.join(SRC, "assets"), path.join(OUT, "assets"));
fs.rmSync(path.join(OUT, "assets/styles.css"));
// Bagify Dashboard as an installable app at /bagify/ (not linked, not indexed; it holds no store data itself).
cp(path.join(SRC, "bagify"), path.join(OUT, "bagify"));
fs.writeFileSync(path.join(OUT, "bagify/index.html"), fs.readFileSync(path.join(__dirname, "bagify-dashboard.html"), "utf8").replace("<title>",
  '<meta name="robots" content="noindex"><meta name="theme-color" content="#0b0b0c"><link rel="manifest" href="/bagify/manifest.webmanifest"><link rel="icon" href="/bagify/icon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/bagify/icon-192.png"><script>if("serviceWorker"in navigator)addEventListener("load",()=>navigator.serviceWorker.register("/bagify/sw.js",{scope:"/bagify/"}))</script><title>'));
const relativize = (html, pathname) => {
  // Offline/artifact preview: turn "/x/" links into relative "../x/index.html" links.
  const depth = pathname.endsWith(".html") ? 0 : pathname.split("/").filter(Boolean).length;
  const pre = depth ? "../".repeat(depth) : "./";
  const fix = u => {
    const [pth, hash = ""] = u.split("#");
    const out = pth === "" || pth.endsWith("/") ? pth + "index.html" : pth;
    return pre + out + (hash ? "#" + hash : "");
  };
  return html.replace(/(href|src)="\/(?!\/)([^"]*)"/g, (_, a, u) => `${a}="${fix(u)}"`)
    .replace(/url\(\/assets/g, `url(${pre}assets`)
    .replace(/window\.STORE=\{/, `window.STORE={"root":${JSON.stringify(pre)},"preview":true,`)
    .replace(/<link rel="manifest"[^>]*>/, "")
    .replace("</title>", `</title><meta name="claude:search" content="Preview of a custom online store for street-style sports and home workout gear. Browse products, add them to a slide-out cart and reach a checkout summary. Dark design with bold condensed type, volt green and orange accents.">`);
};
for (const [p, html] of pages) {
  const file = p.endsWith(".html") ? path.join(OUT, p) : path.join(OUT, p, "index.html");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, PREVIEW ? relativize(html, p) : html);
}
fs.writeFileSync(path.join(OUT, "catalog.json"), JSON.stringify(products.map(pub)));
// Starter data for the Bagify Dashboard app: everything except private supplier details.
fs.writeFileSync(path.join(OUT, "bagify/products.json"), JSON.stringify(products.map(({ supplier, ...p }) => p), null, 2));
fs.writeFileSync(path.join(OUT, "store-config.json"), JSON.stringify({ freeShippingMinCents: cfg.freeShippingMinCents, flatShippingCents: cfg.flatShippingCents, currency: cfg.currency, name: cfg.name }));
fs.writeFileSync(path.join(OUT, "robots.txt"), `User-agent: *\nAllow: /\nDisallow: /checkout/\nDisallow: /thank-you/\nDisallow: /bagify/\nSitemap: ${abs("/sitemap.xml")}\n`);
const today = new Date().toISOString().slice(0, 10);
fs.writeFileSync(path.join(OUT, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.filter(([p, h]) => !h.includes('name="robots" content="noindex"')).map(([p]) => `<url><loc>${abs(p)}</loc><lastmod>${today}</lastmod></url>`).join("\n")}\n</urlset>\n`);
fs.writeFileSync(path.join(OUT, "manifest.webmanifest"), JSON.stringify({ name: cfg.name, short_name: cfg.shortName, start_url: "/", display: "standalone", background_color: "#0b0b0c", theme_color: "#0b0b0c", icons: [{ src: "/assets/img/favicon.svg", sizes: "any", type: "image/svg+xml" }] }));
// Cloudflare Pages headers: long cache for fonts/images, short for HTML, basic security headers.
fs.writeFileSync(path.join(OUT, "_headers"), `/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n  X-Frame-Options: SAMEORIGIN\n  Permissions-Policy: camera=(), microphone=(), geolocation=()\n/assets/fonts/*\n  Cache-Control: public, max-age=31536000, immutable\n/assets/img/*\n  Cache-Control: public, max-age=2592000\n/assets/app.js\n  Cache-Control: public, max-age=3600\n/catalog.json\n  Cache-Control: public, max-age=300\n`);
console.log(`Built ${pages.length} pages and ${products.length} products into dist/${PREVIEW ? " (preview mode)" : ""}`.replace("dist/ (preview", "dist-preview/ (preview"));

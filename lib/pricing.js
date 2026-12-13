// Server-side cart pricing. Never trust prices sent from the browser:
// we only accept product ids, options and quantities, then price them from catalog.json.
export function priceCart(items, catalog, cfg) {
  if (!Array.isArray(items) || items.length === 0) throw new CartError("Your cart is empty.");
  if (items.length > 25) throw new CartError("Too many items in cart.");
  const byId = new Map(catalog.map(p => [p.id, p]));
  const lines = [];
  for (const it of items) {
    const p = byId.get(String(it && it.id));
    if (!p) throw new CartError("An item in your cart is no longer available. Please refresh and try again.");
    if (!p.inStock) throw new CartError(`${p.name} is sold out.`);
    const qty = Number.parseInt(it.qty, 10);
    if (!Number.isInteger(qty) || qty < 1 || qty > 10) throw new CartError("Quantity must be between 1 and 10.");
    let option = typeof it.option === "string" ? it.option : "";
    if (p.options.length) {
      if (!p.options.includes(option)) throw new CartError(`Please choose an option for ${p.name}.`);
    } else option = "";
    lines.push({ id: p.id, name: p.name, option, qty, unit: p.price, image: p.image });
  }
  const subtotal = lines.reduce((s, l) => s + l.unit * l.qty, 0);
  const shipping = subtotal >= cfg.freeShippingMinCents ? 0 : cfg.flatShippingCents;
  return { lines, subtotal, shipping, total: subtotal + shipping };
}
export class CartError extends Error { constructor(m) { super(m); this.status = 400; } }

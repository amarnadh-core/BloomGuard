export function reviewBasket(items) {
  const suppliers = new Map();
  const lines = [];
  let subtotalPaise = 0;
  for (const item of items) {
    const unitPricePaise = Math.round(item.price * 100);
    const totalPaise = unitPricePaise * item.quantity;
    const key = item.supplierId || item.supplier;
    if (!suppliers.has(key)) {
      suppliers.set(key, { supplier: item.supplier, items: [], subtotalPaise: 0 });
    }
    const group = suppliers.get(key);
    group.items.push({ ...item, totalPaise });
    group.subtotalPaise += totalPaise;
    subtotalPaise += totalPaise;
    lines.push({ offerId: item._id, quantity: item.quantity, unitPricePaise, packLabel: item.packLabel });
  }
  return { groups: [...suppliers.values()], subtotalPaise, lines };
}

export function matchesReview(lines, splits) {
  if (!Array.isArray(lines)) return false;
  const expected = new Map(lines.map(line => [line?.offerId, line]));
  const items = splits.flatMap(split => split.items);
  if (expected.size !== lines.length || items.length !== lines.length) return false;
  return items.every(item => {
    const line = expected.get(String(item.offerId));
    return line && line.quantity === item.quantity && line.unitPricePaise === item.unitPricePaise &&
      line.packLabel === item.packLabel;
  });
}

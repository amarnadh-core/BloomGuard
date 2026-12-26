// Demo pricing in INR paise. One shipment per supplier, regardless of pack count.
export const deliveryPerShipmentPaise = 5000;

export function shipmentTotals(subtotalPaise, shipmentCount = 1) {
  const deliveryPaise = deliveryPerShipmentPaise * shipmentCount;
  const totalPaise = subtotalPaise + deliveryPaise;
  if (!Number.isSafeInteger(totalPaise) || totalPaise < 0) throw new RangeError('Invalid shipment total.');
  return { subtotalPaise, deliveryPaise, totalPaise };
}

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
    lines.push({ offerId: item._id, supplierId: item.supplierId, quantity: item.quantity, unitPricePaise, packLabel: item.packLabel });
  }
  const groups = [...suppliers.values()].map(group => ({ ...group, ...shipmentTotals(group.subtotalPaise) }));
  return { groups, lines, ...shipmentTotals(subtotalPaise, groups.length) };
}

export function matchesReview(lines, splits) {
  if (!Array.isArray(lines)) return false;
  const expected = new Map(lines.map(line => [line?.offerId, line]));
  const items = splits.flatMap(split => split.items.map(item => ({ item, supplierId: String(split.supplierId) })));
  if (expected.size !== lines.length || items.length !== lines.length) return false;
  return items.every(({ item, supplierId }) => {
    const line = expected.get(String(item.offerId));
    return line && line.supplierId === supplierId && line.quantity === item.quantity && line.unitPricePaise === item.unitPricePaise &&
      line.packLabel === item.packLabel;
  });
}

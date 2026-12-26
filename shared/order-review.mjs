// Demo pricing in INR paise. One shipment per supplier, regardless of pack count.
export const deliveryPerShipmentPaise = 5000;

// Illustrative only. Round each extended product line and each delivery fee to the nearest paise.
export const demoTaxPercent = 5;
export function demoTax(paise) {
  return Math.round(paise * demoTaxPercent / 100);
}

export function shipmentTotals(items) {
  const subtotalPaise = items.reduce((sum, item) => sum + item.totalPaise, 0);
  const deliveryPaise = deliveryPerShipmentPaise;
  const deliveryTaxPaise = demoTax(deliveryPaise);
  const taxPaise = items.reduce((sum, item) => sum + item.taxPaise, deliveryTaxPaise);
  return { subtotalPaise, deliveryPaise, deliveryTaxPaise, taxPaise, taxPercent: demoTaxPercent,
    totalPaise: subtotalPaise + deliveryPaise + taxPaise };
}

export function orderTotals(groups) {
  const totals = { subtotalPaise: 0, deliveryPaise: 0, deliveryTaxPaise: 0, taxPaise: 0, totalPaise: 0 };
  for (const group of groups) {
    for (const key of Object.keys(totals)) totals[key] += group[key];
  }
  return { ...totals, taxPercent: demoTaxPercent };
}

export function reviewBasket(items) {
  const suppliers = new Map();
  const lines = [];
  for (const item of items) {
    const unitPricePaise = Math.round(item.price * 100);
    const totalPaise = unitPricePaise * item.quantity;
    const key = item.supplierId || item.supplier;
    if (!suppliers.has(key)) {
      suppliers.set(key, { supplier: item.supplier, items: [], subtotalPaise: 0 });
    }
    const group = suppliers.get(key);
    group.items.push({ ...item, totalPaise, taxPaise: demoTax(totalPaise) });
    lines.push({ offerId: item._id, supplierId: item.supplierId, quantity: item.quantity, unitPricePaise, packLabel: item.packLabel });
  }
  const groups = [...suppliers.values()].map(group => ({ ...group, ...shipmentTotals(group.items) }));
  return { groups, lines, ...orderTotals(groups) };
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

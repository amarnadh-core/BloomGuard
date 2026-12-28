import { resolveOffer, isEligibleOffer, Offer, fail } from './offers.js';

// Build the complete allocation in memory first. No partial allocation on a short shipment.
export async function allocate(order, session) {
  const inventory = new Map();
  const assignments = [];
  const now = Date.now();
  for (const split of order.splits) {
    for (const item of split.items) {
      if (!item.offerId || !Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.batchId) {
        throw fail(409, 'This order needs review before payment.');
      }
      const key = String(item.offerId);
      if (!inventory.has(key)) inventory.set(key, await resolveOffer(item.offerId, session));
      const { offer, product, supplier } = inventory.get(key);
      if (!isEligibleOffer(offer, product, supplier) || String(product._id) !== String(item.productId) ||
          String(supplier._id) !== String(split.supplierId) || product.category !== item.category ||
          product.outputUnit !== item.outputUnit || offer.unitsPerPack !== item.unitsPerPack ||
          offer.packLabel !== item.packLabel || Math.round(offer.price * 100) !== item.unitPricePaise ||
          item.quantity < offer.minOrderQuantity) {
        throw fail(409, 'An offer changed. Cancel the unpaid order and review the catalogue.');
      }
      const cutoff = now + offer.minShelfLifeDays * 86400000;
      const batches = offer.batches.filter(row => Number.isSafeInteger(row.quantityAvailable) && row.quantityAvailable > 0 && row.expiresAt && row.expiresAt.getTime() > cutoff)
        .sort((a, b) => a.expiresAt - b.expiresAt);
      const allocations = [];
      let remaining = item.quantity;
      for (const batch of batches) {
        const quantity = Math.min(remaining, batch.quantityAvailable);
        allocations.push({ batch: batch._id, code: batch.batchId, quantity });
        batch.quantityAvailable -= quantity;
        remaining -= quantity;
        if (!remaining) break;
      }
      if (remaining) throw fail(409, 'Stock changed. Cancel this unpaid order and review availability.');
      assignments.push({ item, allocations });
    }
  }
  if (!assignments.length) throw fail(409, 'No items to pay for.');
  if (!session) return; // Preflight only. Recheck in the capture transaction.
  for (const { offer } of inventory.values()) {
    const write = await Offer.updateOne({ _id: offer._id, __v: offer.__v },
      { $set: { batches: offer.batches }, $inc: { __v: 1 } }, { session });
    if (!write.matchedCount) throw fail(503, 'Inventory changed. Retry confirmation.');
  }
  for (const { item, allocations } of assignments) {
    item.allocations = allocations;
    item.batchId = allocations.map(row => row.code).join(', ');
  }
}

export async function restoreAllocation(order, session) {
  let checkStock = false;
  for (const split of order.splits) {
    for (const item of split.items) {
      for (const row of item.allocations || []) {
        const result = await Offer.updateOne({ _id: item.offerId, batches: { $elemMatch: {
          _id: row.batch, batchId: row.code
        } } }, { $inc: { 'batches.$.quantityAvailable': row.quantity, __v: 1 } }, { session });
        if (!result.matchedCount) checkStock = true;
      }
    }
  }
  return checkStock;
}

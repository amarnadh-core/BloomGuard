import mongoose from 'mongoose';
import { resolveOffer, isEligibleOffer } from '../server/src/offers.js';

// Test fixtures only. Never expose this helper as an API or advance an unpaid order.
export async function allocateDemo({ orderId, owner, key, offers }) {
  if (mongoose.connection.name !== 'bloomguard_demo' || !key.startsWith('fixture-')) {
    throw new Error('Isolated delivery fixture required');
  }
  return mongoose.connection.transaction(async session => {
    const order = await mongoose.model('Order').findOne({ _id: orderId, owner, checkoutKey: key }).session(session);
    if (!order || order.status !== 'CONFIRMED' || !order.splits.length ||
        order.splits.some(split => split.status !== 'CONFIRMED' || !split.items.length)) {
      throw new Error('Confirmed fixture required');
    }
    const items = order.splits.flatMap(split => split.items);
    if (items.every(item => item.batchId)) return order;
    if (items.some(item => item.batchId)) throw new Error('Unexpected partial allocation');
    const now = Date.now();
    for (const split of order.splits) {
      for (const item of split.items) {
        if (!offers.includes(String(item.offerId)) || !Number.isSafeInteger(item.quantity) || item.quantity < 1) {
          throw new Error('Invalid fixture line');
        }
        const { offer, product, supplier } = await resolveOffer(item.offerId, session);
        if (!isEligibleOffer(offer, product, supplier) || !offer.product.equals(item.productId) ||
            !offer.supplier.equals(split.supplierId) || product.category !== item.category) {
          throw new Error('Ineligible offer');
        }
        // The current order snapshot can trace one batch per line.
        const cutoff = now + offer.minShelfLifeDays * 86400000;
        const batch = offer.batches.filter(row => row.batchId && row.expiresAt > cutoff &&
          row.quantityAvailable >= item.quantity).sort((a, b) => a.expiresAt - b.expiresAt)[0];
        if (!batch) throw new Error('No eligible batch for the full line');
        const change = await mongoose.model('Offer').updateOne(
          { _id: offer._id, __v: offer.__v },
          { $inc: { 'batches.$[lot].quantityAvailable': -item.quantity, __v: 1 } },
          { session, arrayFilters: [{ 'lot._id': batch._id, 'lot.quantityAvailable': { $gte: item.quantity } }] }
        );
        if (change.modifiedCount !== 1) throw new Error('Stock changed');
        item.batchId = batch.batchId;
      }
    }
    await order.save({ session });
    return order;
  });
}

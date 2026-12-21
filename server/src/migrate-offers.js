import mongoose from 'mongoose';
import { Offer } from './offers.js';
import { Supplier } from './suppliers.js';

export async function migrateOffers(productIds) {
  const query = { supplier: { $type: 'string', $ne: '' } };
  if (productIds) query._id = { $in: productIds };
  const products = await mongoose.model('Product').find(query).lean();
  let created = 0;
  for (const product of products) {
    await mongoose.connection.transaction(async session => {
      if (await Offer.exists({ legacyProductId: product._id }).session(session)) return;
      const name = product.supplier.trim();
      let supplier = await Supplier.findOne({ nameKey: name.toLowerCase() }).session(session);
      if (!supplier) [supplier] = await Supplier.create([{ name, nameKey: name.toLowerCase(), status: 'PENDING' }], { session });
      await Offer.create([{ _id: product._id, legacyProductId: product._id, product: product._id, supplier: supplier._id, price: product.price, packLabel: product.packLabel || 'Legacy pack — review required', unitsPerPack: null, minOrderQuantity: 1, minShelfLifeDays: product.minShelfLifeDays || 0, active: false, batches: product.batches || [] }], { session });
      created++;
    });
  }
  return { inspected: products.length, created };
}

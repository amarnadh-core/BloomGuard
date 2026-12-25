import mongoose from 'mongoose';
import { resolveOffer, isEligibleOffer, availablePacks } from './offers.js';

function cartLine(id, quantity, offer, product, supplier) {
  return {
    _id: id, offerId: id, productId: product?._id,
    name: product?.name || 'Unavailable product', supplierId: supplier?._id, supplier: supplier?.name || 'Unavailable supplier',
    price: offer.price, packLabel: offer.packLabel, quantity,
    minOrderQuantity: offer.minOrderQuantity, availablePacks: availablePacks(offer),
    unavailable: !isEligibleOffer(offer, product, supplier)
  };
}

const Cart = mongoose.model('Cart', new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, required: true, unique: true },
  // product remains readable for pre-migration carts; its legacy ID maps to the migrated offer.
  items: [{ _id: false, product: mongoose.Schema.Types.ObjectId, offer: { type: mongoose.Schema.Types.ObjectId, ref: 'Offer' }, quantity: { type: Number, min: 1, max: 999, required: true } }]
}, { timestamps: true }));

export function installCart(app, requireAuth, requireRole) {
  app.use('/api/v1/cart', requireAuth, requireRole('CUSTOMER'), (_req, res, next) => {
    if (mongoose.connection.readyState !== 1) return res.status(503).json({ error: { message: 'Cart storage is temporarily unavailable.' } });
    next();
  });
  app.get('/api/v1/cart', async (req, res, next) => {
    try {
      const cart = await Cart.findOne({ owner: req.auth.sub }).lean(), data = [];
      for (const item of cart?.items || []) {
        const id = item.offer || item.product;
        try {
          const { offer, product, supplier } = await resolveOffer(id);
          data.push(cartLine(id, item.quantity, offer, product, supplier));
        } catch (error) {
          if (error.status !== 409) throw error;
          data.push({ _id: id, offerId: id, name: 'Unavailable legacy offer — remove and select a current offer', price: 0, quantity: item.quantity, unavailable: true });
        }
      }
      res.json({ data });
    } catch (error) { next(error); }
  });
  app.put('/api/v1/cart/items/:id', async (req, res, next) => {
    try {
      const quantity = req.body?.quantity;
      if (!mongoose.isValidObjectId(req.params.id) || !Number.isInteger(quantity) || quantity < 0 || quantity > 999) return res.status(400).json({ error: { message: 'Use a valid offer ID and quantity from 0 to 999.' } });
      let data = null;
      if (quantity) {
        const { offer, product, supplier } = await resolveOffer(req.params.id);
        if (!isEligibleOffer(offer, product, supplier)) return res.status(409).json({ error: { message: 'Offer unavailable.' } });
        if (quantity < offer.minOrderQuantity || quantity > availablePacks(offer)) return res.status(409).json({ error: { message: `Order at least ${offer.minOrderQuantity} packs, within available unexpired stock.` } });
        data = cartLine(req.params.id, quantity, offer, product, supplier);
      }
      const id = new mongoose.Types.ObjectId(req.params.id);
      const owner = new mongoose.Types.ObjectId(req.auth.sub);
      const otherItems = { $filter: {
        input: { $ifNull: ['$items', []] },
        as: 'item',
        cond: { $ne: [{ $ifNull: ['$$item.offer', '$$item.product'] }, id] }
      } };
      const update = [{ $set: {
        items: { $concatArrays: [otherItems, quantity ? [{ offer: id, quantity }] : []] },
        updatedAt: '$$NOW'
      } }];
      try {
        await Cart.updateOne({ owner }, update, { upsert: true, updatePipeline: true });
      } catch (error) {
        // A simultaneous first add can create the owner's cart first.
        if (error.code !== 11000) throw error;
        await Cart.updateOne({ owner }, update, { updatePipeline: true });
      }
      res.json({ ok: true, data });
    } catch (error) { if (error.status) return res.status(error.status).json({ error: { message: error.message } }); next(error); }
  });
}

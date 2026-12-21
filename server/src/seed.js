import 'dotenv/config';
import mongoose from 'mongoose';
import { migrateOffers } from './migrate-offers.js';

const productSchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true },
  category: { type: String, enum: ['PREDATOR_MITE', 'TRICHOGRAMMA_CARD', 'PHEROMONE_TRAP'], required: true },
  targetPests: [String], packLabel: String, price: Number, supplier: String,
  freshness: String, tag: String, icon: String, accent: String,
  active: { type: Boolean, default: true },
  batches: [{ batchId: String, expiresAt: Date, quantityAvailable: Number }]
}, { timestamps: true });
const Product = mongoose.model('Product', productSchema);

const products = [
  { name: 'Neoseiulus californicus', category: 'PREDATOR_MITE', targetPests: ['Two-spotted spider mite'], packLabel: '10,000 mites / pack', supplier: 'BioShield Organics', price: 1240, freshness: 'Fresh · expires in 18 days', tag: 'Protected crops', icon: '◌', accent: 'sage', batches: [{ batchId: 'BSO-PM-2026-12-A', expiresAt: new Date('2027-01-05'), quantityAvailable: 48 }] },
  { name: 'TrichoGuard chilonis cards', category: 'TRICHOGRAMMA_CARD', targetPests: ['Fruit borer', 'Shoot borer'], packLabel: '10 cards / pack', supplier: 'Kisan BioWorks', price: 780, freshness: 'Fresh · emergence window 7–10 days', tag: 'Most popular', icon: '✳', accent: 'gold', batches: [{ batchId: 'KBW-TC-2026-12-A', expiresAt: new Date('2027-01-02'), quantityAvailable: 75 }] },
  { name: 'Fruit fly lure + delta trap', category: 'PHEROMONE_TRAP', targetPests: ['Fruit fly'], packLabel: '5 traps / pack', supplier: 'EcoSignal Labs', price: 525, freshness: 'Effective for 45 days', tag: 'Easy to start', icon: '⌁', accent: 'blue', batches: [{ batchId: 'ESL-PT-2026-12-A', expiresAt: new Date('2027-06-01'), quantityAvailable: 120 }] }
];

const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('MONGODB_URI is required.');
await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
for (const product of products) await Product.updateOne({ name: product.name }, { $setOnInsert: product }, { upsert: true });
await mongoose.model('Offer').init();
const seeded = await Product.find({ name: { $in: products.map(p => p.name) } });
console.log(JSON.stringify(await migrateOffers(seeded.map(p => p._id))));
console.log(`Seeded ${products.length} catalogue products into MongoDB.`);
await mongoose.disconnect();

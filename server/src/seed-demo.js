import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';

const uri = process.env.DEMO_MONGODB_URI;
if (!uri || new URL(uri).pathname !== '/bloomguard_demo') {
  throw new Error('Set DEMO_MONGODB_URI with an explicit /bloomguard_demo database path.');
}

// Register the regular app models without starting an HTTP listener.
process.env.VERCEL = '1';
process.env.JWT_SECRET ||= randomBytes(32).toString('hex');
await import('./index.js');

const credentialsPath = new URL('../.env.demo', import.meta.url);
const email = 'manager@bloomguard.example';
if (!existsSync(credentialsPath)) {
  writeFileSync(credentialsPath, `DEMO_EMAIL=${email}\nDEMO_PASSWORD=${randomBytes(24).toString('base64url')}\n`, { flag: 'wx', mode: 0o600 });
}
const password = dotenv.parse(readFileSync(credentialsPath)).DEMO_PASSWORD;
if (!password || password.length < 24) throw new Error('The local demo password must have at least 24 characters.');

const expiry = new Date(Date.now() + 180 * 86400000);
const fixtures = [
  ['101', 'Greenhouse Monitor Kit', 'PHEROMONE_TRAP', 'traps', 5, 450, 'Meadow Supply', 'Training pest'],
  ['102', 'Beneficial Mite Pack', 'PREDATOR_MITE', 'units', 25, 850, 'Canopy Supply', 'Training mite'],
  ['103', 'Beneficial Insect Cards', 'TRICHOGRAMMA_CARD', 'cards', 10, 620, 'Canopy Supply', 'Training borer']
];
const id = suffix => new mongoose.Types.ObjectId(suffix.padStart(24, '0'));
async function insertFixture(model, key, data) {
  return mongoose.model(model).updateOne(key, { $setOnInsert: data }, { upsert: true });
}
async function addOffer(key, product, supplier, units, unit, price) {
  await insertFixture('Offer', { _id: id(key) }, {
    product, supplier, unitsPerPack: units, packLabel: `${units} ${unit} per pack`,
    price, minOrderQuantity: 1, minShelfLifeDays: 7, active: true,
    batches: [{ batchId: `DEMO-${key}`, expiresAt: expiry, quantityAvailable: 60 }]
  });
}

try {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000, maxPoolSize: 3 });
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  const existing = await mongoose.model('User').findOne({ email });
  if (existing && (existing.role !== 'CUSTOMER' || existing.status !== 'ACTIVE' || !await bcrypt.compare(password, existing.passwordHash))) {
    throw new Error('An existing demo account does not match the local demo credentials. No fixture records changed.');
  }
  await insertFixture('User', { email }, {
    name: 'BloomGuard Demo Manager', role: 'CUSTOMER', status: 'ACTIVE', passwordHash: await bcrypt.hash(password, 12)
  });
  const suppliers = new Map();
  for (const [index, label] of ['Meadow Supply', 'Canopy Supply'].entries()) {
    const supplier = id(`20${index}`);
    const name = `Demo · ${label}`;
    const authorisations = [...new Set(fixtures.map(row => row[2]))].map(category => ({
      title: 'Fictional training authorisation', reference: `DEMO-${category}`,
      category, status: 'APPROVED', expiresAt: expiry
    }));
    await insertFixture('Supplier', { _id: supplier }, { name, nameKey: name.toLowerCase(), status: 'VERIFIED', authorisations });
    suppliers.set(label, supplier);
  }
  for (const [key, title, category, outputUnit, units, price, vendor, pest] of fixtures) {
    const product = id(key);
    await insertFixture('Product', { _id: product }, { name: `Demo · ${title}`, category, outputUnit, targetPests: [pest], active: true });
    await addOffer(`3${key}`, product, suppliers.get(vendor), units, outputUnit, price);
  }
  await addOffer('3104', id('101'), suppliers.get('Canopy Supply'), 10, 'traps', 790);
  await insertFixture('Content', { _id: id('401') }, {
    title: 'Try BloomGuard with sample data', kind: 'ARTICLE', status: 'PUBLISHED',
    body: 'Browse the three demo products. Compare both offers on Greenhouse Monitor Kit, add packs from two suppliers, and create an unpaid order with a fictional address. Visit order history to see how it splits. All products, suppliers and authorisations in this database are fictional.'
  });
  await insertFixture('Content', { _id: id('402') }, {
    title: 'Will a demo order dispatch or charge me?', kind: 'FAQ', status: 'PUBLISHED',
    body: 'No. This is a demonstration. Use fictional delivery details. No payment integration is enabled.'
  });
  console.log('Seeded the demo catalogue and customer. Sign-in details are in ignored server/.env.demo.');
} catch (error) {
  if (error.name === 'MongoServerSelectionError' || error.code === 18) {
    console.error('Could not connect to the demo database. Check database credentials and the Atlas IP access list.');
    process.exitCode = 1;
  } else {
    throw error;
  }
} finally {
  await mongoose.disconnect();
}

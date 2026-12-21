import mongoose from 'mongoose';
process.env.PORT = '0';
const { server } = await import('./index.js');
const { migrateOffers } = await import('./migrate-offers.js');
try {
  await mongoose.connection.asPromise(); await mongoose.model('Offer').init();
  const result = await migrateOffers();
  await mongoose.connection.collection('migrationruns').insertOne({ name: 'supplier-offer-separation-v1', completedAt: new Date(), ...result });
  console.log(JSON.stringify(result));
  console.log('Legacy products and order history preserved. Migrated offers are inactive until pack conversion is reviewed.');
} finally { await mongoose.disconnect(); await new Promise(resolve => server.close(resolve)); }

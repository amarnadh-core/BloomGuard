import 'dotenv/config';
import mongoose from 'mongoose';

const email = process.argv[2]?.trim().toLowerCase();
if (!email || !email.includes('@')) throw new Error('Usage: npm run admin -- existing-account@example.com');
try {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  const result = await mongoose.connection.collection('users').updateOne({ email, status: 'ACTIVE' }, { $set: { role: 'ADMIN', updatedAt: new Date() } });
  if (!result.matchedCount) throw new Error('No active registered account found for that email.');
  console.log('Admin role assigned. Sign out and sign in again to display admin controls.');
} finally { await mongoose.disconnect(); }

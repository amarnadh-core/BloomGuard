import 'dotenv/config';
import express from 'express';
import { installDownloads } from './attachments.js';
import cors from 'cors';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { installCart } from './cart.js';
import { installOrders } from './orders.js';
import { installAdmin } from './admin.js';
import { installOfferCatalogue } from './offers.js';
import { installPublicAdvisory } from './advisory.js';
import { installPublicContent } from './content.js';

const app = express();
export { app };
export default app;
const onVercel = process.env.VERCEL === '1';
const mongoUri = process.env.MONGODB_URI;
let mongoConnection;
function connectDatabase() {
  if (mongoose.connection.readyState === 1) return Promise.resolve();
  mongoConnection ??= mongoose.connect(mongoUri, {
    serverSelectionTimeoutMS: 5000,
    maxPoolSize: 5
  }).finally(() => { mongoConnection = undefined; });
  return mongoConnection;
}
app.use(cors({ origin: process.env.WEB_ORIGIN || 'http://localhost:3000' }));
app.use('/api/v1', async (_req, res, next) => {
  if (!mongoUri && !onVercel) return next();
  if (!mongoUri) return res.status(503).json({ error: { message: 'Database is not configured.' } });
  try { await connectDatabase(); next(); }
  catch { res.status(503).json({ error: { message: 'Database is temporarily unavailable.' } }); }
});
// Preserve the exact signed bytes before the JSON parser runs.
app.post('/api/v1/payments/razorpay/webhook', express.raw({ type: 'application/json', limit: '256kb', inflate: false }));
const json = express.json({ limit: '1mb' });
app.use((req, res, next) => {
  const fileForm = (['POST', 'PUT'].includes(req.method) && /^\/api\/v1\/admin\/products(?:\/[^/]+)?\/?$/i.test(req.path)) ||
    (req.method === 'PUT' && /^\/api\/v1\/admin\/suppliers\/[^/]+\/?$/i.test(req.path)) ||
    (req.method === 'POST' && /^\/api\/v1\/orders\/[^/]+\/incidents\/?$/i.test(req.path));
  if (fileForm) return next();
  json(req, res, next);
});
app.use('/api/v1/auth', (_req, res, next) => {
  if (process.env.MONGODB_URI && mongoose.connection.readyState !== 1) return res.status(503).json({ error: { message: 'Account storage is temporarily unavailable. Please retry.' } });
  next();
});

const productSchema = new mongoose.Schema({
  outputUnit: { type: String, default: '' },
  supplierId: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier' },
  name: { type: String, required: true }, category: { type: String, required: true },
  photo: new mongoose.Schema({ id: mongoose.Schema.Types.ObjectId, alt: String }, { _id: false, id: false }),
  additionalPhotos: [new mongoose.Schema({ id: mongoose.Schema.Types.ObjectId, alt: String }, { _id: false, id: false })],
  targetPests: [String], packLabel: String, price: Number, supplier: String, minShelfLifeDays: { type: Number, default: 0 }, active: { type: Boolean, default: true },
  batches: [{ batchId: String, expiresAt: Date, quantityAvailable: Number }]
}, { timestamps: true, optimisticConcurrency: true });
const Product = mongoose.model('Product', productSchema);
const userSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true },
  name: { type: String, required: true, trim: true },
  role: { type: String, enum: ['CUSTOMER', 'ADMIN'], default: 'CUSTOMER' },
  status: { type: String, enum: ['ACTIVE', 'SUSPENDED'], default: 'ACTIVE' }
}, { timestamps: true });
const User = mongoose.model('User', userSchema);
const memoryUsers = new Map();
const jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret || jwtSecret.trim().length < 32 || jwtSecret.trim() === 'replace-with-a-long-random-secret') {
  throw new Error('Set JWT_SECRET to a fresh random value of at least 32 characters. See README.md for setup.');
}

function publicUser(user) { return { id: String(user._id || user.id), email: user.email, name: user.name, role: user.role, status: user.status }; }
function issueToken(user) { return jwt.sign({ sub: String(user._id || user.id), role: user.role, email: user.email }, jwtSecret, { expiresIn: '7d' }); }
function validateCredentials(body) { return typeof body?.email === 'string' && body.email.includes('@') && typeof body?.password === 'string' && body.password.length >= 8; }
async function findUserByEmail(email) { return mongoose.connection.readyState === 1 ? User.findOne({ email: email.toLowerCase() }) : memoryUsers.get(email.toLowerCase()); }
async function findUserById(id) { return mongoose.connection.readyState === 1 ? User.findById(id) : [...memoryUsers.values()].find((user) => String(user.id) === String(id)); }
async function requireAuth(req, res, next) {
  const header = req.get('authorization') || '';
  if (!header.startsWith('Bearer ')) return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'A bearer token is required.' } });
  try { const claims = jwt.verify(header.slice(7), jwtSecret); const user = await findUserById(claims.sub); if (!user || user.status !== 'ACTIVE') return res.status(401).json({ error: { message: 'Account unavailable.' } }); req.auth = { sub: String(user._id || user.id), role: user.role }; next(); } catch { return res.status(401).json({ error: { code: 'INVALID_TOKEN', message: 'The session token is invalid or expired.' } }); }
}
function requireRole(role) { return (req, res, next) => { if (req.auth?.role !== role) return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'You do not have permission to access this resource.' } }); next(); }; }

app.get('/api/v1/health', (_req, res) => res.json({ ok: true, service: 'precision-pollination-api' }));
app.post('/api/v1/auth/register', async (req, res, next) => { try { if (!validateCredentials(req.body) || typeof req.body.name !== 'string' || req.body.name.trim().length < 2) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'name, a valid email, and a password of at least 8 characters are required.' } }); const email = req.body.email.trim().toLowerCase(); if (await findUserByEmail(email)) return res.status(409).json({ error: { code: 'EMAIL_IN_USE', message: 'An account already exists for this email.' } }); const user = { id: new mongoose.Types.ObjectId().toString(), email, name: req.body.name.trim(), passwordHash: await bcrypt.hash(req.body.password, 12), role: 'CUSTOMER', status: 'ACTIVE' }; if (mongoose.connection.readyState === 1) { const saved = await User.create({ email: user.email, name: user.name, passwordHash: user.passwordHash, role: user.role, status: user.status }); return res.status(201).json({ data: { user: publicUser(saved), token: issueToken(saved) } }); } memoryUsers.set(email, user); return res.status(201).json({ data: { user: publicUser(user), token: issueToken(user) }, source: 'memory' }); } catch (error) { next(error); } });
app.post('/api/v1/auth/login', async (req, res, next) => { try { if (!validateCredentials(req.body)) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'A valid email and password are required.' } }); const user = await findUserByEmail(req.body.email.trim().toLowerCase()); if (!user || !(await bcrypt.compare(req.body.password, user.passwordHash))) return res.status(401).json({ error: { code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.' } }); if (user.status !== 'ACTIVE') return res.status(403).json({ error: { code: 'ACCOUNT_SUSPENDED', message: 'This account is suspended.' } }); res.json({ data: { user: publicUser(user), token: issueToken(user) } }); } catch (error) { next(error); } });
app.get('/api/v1/auth/me', requireAuth, async (req, res, next) => { try { const user = await findUserById(req.auth.sub); if (!user) return res.status(401).json({ error: { code: 'USER_NOT_FOUND', message: 'The account no longer exists.' } }); res.json({ data: { user: publicUser(user) } }); } catch (error) { next(error); } });
app.get('/api/v1/admin/health', requireAuth, requireRole('ADMIN'), (_req, res) => res.json({ ok: true, scope: 'admin' }));
installOfferCatalogue(app);
installPublicAdvisory(app);
installPublicContent(app);
installCart(app, requireAuth, requireRole);
installOrders(app, requireAuth, requireRole);
installAdmin(app, requireAuth, requireRole);
installDownloads(app, requireAuth);
app.use((error, _req, res, next) => {
  if (error.type === 'entity.too.large') return res.status(413).json({ error: { message: 'Upload too large. Attach up to 2 MB per save.' } });
  if (error.type === 'entity.parse.failed') return res.status(400).json({ error: { message: 'Invalid JSON.' } });
  next(error);
});
app.use((error, _req, res, _next) => { res.status(error.code === 11000 ? 409 : 500).json({ error: { code: 'REQUEST_FAILED', message: error.code === 11000 ? 'This record already exists.' : 'Something went wrong.' } }); });

const port = Number(process.env.PORT || 4000);
if (!onVercel && mongoUri) connectDatabase().then(() => console.log('MongoDB connected')).catch(() => console.error('MongoDB connection failed. Check the URI and Atlas IP access list.'));
export const server = onVercel ? null : app.listen(port, () => console.log(`API listening on http://localhost:${port}`));

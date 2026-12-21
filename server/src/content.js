import mongoose from 'mongoose';

const Content = mongoose.model('Content', new mongoose.Schema({
  title: { type: String, required: true, maxlength: 200 },
  kind: { type: String, enum: ['ARTICLE', 'FAQ'], required: true },
  body: { type: String, required: true, maxlength: 30000 },
  source: { type: String, maxlength: 1000 },
  status: { type: String, enum: ['DRAFT', 'PUBLISHED'], default: 'DRAFT' },
  author: mongoose.Schema.Types.ObjectId
}, { timestamps: true, optimisticConcurrency: true }));
const route = fn => async (req, res, next) => { try { await fn(req, res); } catch (error) { if (error.status) return res.status(error.status).json({ error: { message: error.message } }); next(error); } };
const fail = (status, message) => Object.assign(new Error(message), { status });
function input(body) {
  const data = {};
  for (const [key, max] of [['title', 200], ['body', 30000], ['source', 1000]]) {
    if (typeof body?.[key] !== 'string' || body[key].length > max || (key !== 'source' && !body[key].trim())) throw fail(400, `Enter a valid ${key} (maximum ${max} characters).`);
    data[key] = body[key].trim();
  }
  if (!['ARTICLE', 'FAQ'].includes(body.kind) || !['DRAFT', 'PUBLISHED'].includes(body.status)) throw fail(400, 'Invalid content kind or status.');
  return { ...data, kind: body.kind, status: body.status };
}
export function installPublicContent(app) {
  app.get('/api/v1/content', route(async (_req, res) => {
    if (mongoose.connection.readyState !== 1) throw fail(503, 'Learning content is temporarily unavailable.');
    res.json({ data: await Content.find({ status: 'PUBLISHED' }).select('title kind body source updatedAt').sort({ updatedAt: -1 }).limit(100) });
  }));
}
export function installAdminContent(app) {
  app.get('/api/v1/admin/content', route(async (_req, res) => res.json({ data: await Content.find().sort({ updatedAt: -1 }).limit(200) })));
  app.post('/api/v1/admin/content', route(async (req, res) => {
    const data = input(req.body); let result;
    await mongoose.connection.transaction(async session => {
      [result] = await Content.create([{ ...data, author: req.auth.sub }], { session });
      await mongoose.model('AuditLog').create([{ actor: req.auth.sub, action: 'CONTENT_CREATED', after: result.toObject() }], { session });
    });
    res.status(201).json({ data: result });
  }));
  app.put('/api/v1/admin/content/:id', route(async (req, res) => {
    const data = input(req.body);
    if (!mongoose.isValidObjectId(req.params.id) || !Number.isInteger(req.body.version)) throw fail(400, 'Valid content ID and version required.');
    let result;
    await mongoose.connection.transaction(async session => {
      const record = await Content.findById(req.params.id).session(session);
      if (!record) throw fail(404, 'Content not found.');
      if (record.__v !== req.body.version) throw fail(409, 'Content changed. Reload before saving.');
      const before = record.toObject(); record.set(data); await record.save({ session }); result = record;
      await mongoose.model('AuditLog').create([{ actor: req.auth.sub, action: 'CONTENT_UPDATED', before, after: record.toObject() }], { session });
    });
    res.json({ data: result });
  }));
  app.get('/api/v1/admin/orders', route(async (_req, res) => res.json({ data: await mongoose.model('Order').find().sort({ createdAt: -1 }).limit(100) })));
}

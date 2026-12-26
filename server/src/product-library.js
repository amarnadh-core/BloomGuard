import mongoose from 'mongoose';
import { categoryNames } from '../../shared/supplier-review.mjs';
import { prepareFile } from './attachments.js';

const Category = mongoose.model('ProductCategory', new mongoose.Schema({
  archivedAt: Date, mergedInto: String, revision: { type: Number, default: 0 },
  labelKey: { type: String, unique: true, sparse: true },
  _id: String, name: { type: String, required: true }, createdBy: mongoose.Schema.Types.ObjectId
}, { timestamps: true }));

// Keep public catalogue images separate from private evidence and audit snapshots.
const Photo = mongoose.model('ProductPhoto', new mongoose.Schema({
  bytes: { type: Buffer, required: true, select: false }, type: String
}));
const invalid = message => Object.assign(new Error(message), { status: 400 });

export async function categoryList() {
  const custom = await Category.find({ archivedAt: null }).sort({ name: 1 }).select('name').lean();
  return { ...categoryNames, ...Object.fromEntries(custom.map(row => [row._id, row.name])) };
}

// Take a write lock in the same transaction as each new category reference.
export async function lockCategories(codes, session) {
  for (const code of [...new Set(codes)].sort()) {
    if (Object.hasOwn(categoryNames, code)) continue;
    const result = await Category.updateOne({ _id: code, archivedAt: null }, { $inc: { revision: 1 } }, { session });
    if (!result.matchedCount) throw Object.assign(new Error('Category changed. Reload before saving.'), { status: 409 });
  }
}

export async function closeCategory(code, body, session) {
  const { action, target, previous, destinationName, count } = body || {};
  const merge = action === 'merge';
  if (!merge && action !== 'retire') throw invalid('Choose merge or retire.');
  const source = await Category.findById(code).session(session);
  if (!source || source.archivedAt) throw invalid('Select an active custom category.');
  if (source.name !== previous) throw Object.assign(new Error('Category changed. Reload first.'), { status: 409 });
  const Product = mongoose.model('Product');
  const ids = await Product.find({ category: code }).session(session).distinct('_id');
  if (!merge && ids.length) throw invalid('Move all products before retiring this category.');
  if (merge) {
    if (typeof target !== 'string' || target === code) throw invalid('Choose a different destination.');
    await lockCategories([target], session);
    const label = categoryNames[target] ?? (await Category.findById(target).session(session))?.name;
    if (label !== destinationName || count !== ids.length) {
      throw Object.assign(new Error('Destination or product count changed. Reload first.'), { status: 409 });
    }
    if (await mongoose.model('AdvisoryRule').exists({ product: { $in: ids }, status: 'ACTIVE' }).session(session)) {
      throw invalid('Retire active guidance for these products before merging.');
    }
    // Preserve product IDs and all historical line items. Eligibility uses the destination code.
    await Product.updateMany({ category: code }, { $set: { category: target }, $inc: { __v: 1 } }, { session });
    source.mergedInto = target;
  }
  source.archivedAt = new Date();
  await source.save({ session });
  return { code, name: source.name, action, moved: ids.length, target: source.mergedInto };
}

function categoryLabel(value) {
  const name = typeof value === 'string' ? value.normalize('NFKC').trim().replace(/\s+/g, ' ') : '';
  const code = name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  if (name.length > 64 || !/^[A-Z][A-Z0-9_]{1,63}$/.test(code)) {
    throw invalid('Enter a category name with 2–64 characters, starting with a letter and using English letters for its code.');
  }
  const reserved = Object.values(categoryNames).some(label => label.toUpperCase() === name.toUpperCase());
  if (reserved || Object.hasOwn(categoryNames, code)) throw Object.assign(new Error('This category already exists.'), { status: 409 });
  return { name, code };
}

export async function renameCategory(id, value, previous, session) {
  if (typeof previous !== 'string') throw invalid('Provide the current category name.');
  const { name, code } = categoryLabel(value);
  const row = await Category.findById(id).session(session);
  if (!row || row.archivedAt) throw invalid('Choose a custom category.');
  if (row.name !== previous) throw Object.assign(new Error('Category changed. Reload before renaming.'), { status: 409 });
  if (code !== id && await Category.exists({ _id: code }).session(session)) {
    throw Object.assign(new Error('This category already exists.'), { status: 409 });
  }
  row.set({ name, labelKey: code });
  await row.save({ session });
  return { code: id, name };
}

export async function createCategory(value, actor, session) {
  const { name, code } = categoryLabel(value);
  if (await Category.exists({ _id: code }).session(session)) {
    throw Object.assign(new Error('This category already exists.'), { status: 409 });
  }
  await Category.create([{ _id: code, name, labelKey: code, createdBy: actor }], { session });
  return { code, name };
}

export async function photoInput(body) {
  if (body.removePhoto === true && body.photo) throw invalid('Choose either replacement or removal.');
  if (body.removePhoto === true) return null;
  if (body.photo === undefined && body.photoAlt === undefined) return undefined;
  if (body.photo !== undefined && !['image/jpeg', 'image/png'].includes(body.photo?.type)) throw invalid('Choose a JPG or PNG product photo.');
  const alt = typeof body.photoAlt === 'string' ? body.photoAlt.trim() : '';
  if (!body.photo && !alt) return undefined;
  if (!alt || alt.length > 160) throw invalid('Describe the product photo in up to 160 characters.');
  if (!body.photo) return { alt };
  const { bytes, type } = await prepareFile(body.photo, true);
  return { bytes, type, alt };
}

export async function setPhoto(product, file, session) {
  if (file === undefined) return;
  if (file && !file.bytes) {
    if (!product.photo?.id) throw invalid('Select a photo before entering its description.');
    product.photo.alt = file.alt;
    return;
  }
  if (product.photo?.id) await Photo.deleteOne({ _id: product.photo.id }, { session });
  product.photo = undefined;
  if (file) {
    const [saved] = await Photo.create([{ bytes: file.bytes, type: file.type }], { session });
    product.photo = { id: saved._id, alt: file.alt };
  }
}

export async function sendPhoto(res, id) {
  const photo = await Photo.findById(id).select('+bytes');
  if (!photo) return res.sendStatus(404);
  res.set({ 'Content-Type': photo.type, 'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" });
  res.send(photo.bytes);
}

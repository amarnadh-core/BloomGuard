import { createHash } from 'node:crypto';
import express from 'express';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { PDFDocument, PDFName } from 'pdf-lib';

const limit = 2 * 1024 * 1024;
const formats = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' };
const invalid = message => Object.assign(new Error(message), { status: 400 });

// File contents live outside of supplier, order, and audit records.
const Attachment = mongoose.model('Attachment', new mongoose.Schema({
  actor: { type: mongoose.Schema.Types.ObjectId, required: true },
  kind: { type: String, enum: ['authorisation', 'incident'], required: true },
  bytes: { type: Buffer, required: true, select: false }
}, { timestamps: true }));
export const attachmentInfo = new mongoose.Schema({
  id: mongoose.Schema.Types.ObjectId, name: String, type: String, size: Number, sha256: String
}, { _id: false, id: false });

// Only authenticated file forms receive the larger JSON allowance.
export const parseFiles = express.json({ limit: '3mb', inflate: false });

async function checkPdf(bytes) {
  const raw = bytes.toString('latin1');
  if (!raw.startsWith('%PDF-') || !raw.trimEnd().endsWith('%%EOF') || /\/ObjStm\b|\/XRef\b/.test(raw)) {
    throw invalid('Use a simple PDF. Print to PDF or upload a JPG or PNG scan.');
  }
  const pdf = await PDFDocument.load(bytes, { throwOnInvalidObject: true, updateMetadata: false });
  if (!pdf.getPageCount() || pdf.getPageCount() > 25) throw invalid('Use a PDF with 1 to 25 pages.');
  const forbidden = new Set(['JS', 'JavaScript', 'OpenAction', 'AA', 'EmbeddedFiles', 'EmbeddedFile',
    'Launch', 'RichMedia', 'XFA', 'AcroForm', 'SubmitForm', 'ImportData', 'GoToR', 'ObjStm']);
  for (const [, obj] of pdf.context.enumerateIndirectObjects()) {
    const tokens = (obj.dict instanceof Map ? obj : (obj.dict || obj)).toString().match(/\/[\w#]+/g) || [];
    if (tokens.some(token => forbidden.has(PDFName.of(token.slice(1)).decodeText()))) {
      throw invalid('Use a flat PDF without active content, forms or embedded files.');
    }
  }
}

export async function prepareFile(upload, productPhoto = false) {
  if (upload === undefined || upload === null) return null;
  const { name, type, base64 } = upload;
  if (typeof name !== 'string' || !name.trim() || name.length > 150 || /[\\/\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(name) ||
      typeof type !== 'string' || !Object.hasOwn(formats, type) || typeof base64 !== 'string' ||
      !base64.length || base64.length > Math.ceil(limit / 3) * 4) {
    throw invalid('Choose a PDF, JPG or PNG file up to 2 MB.');
  }
  const extension = formats[type];
  const suffix = name.split('.').pop().toLowerCase();
  if (!name.includes('.') || (suffix !== extension && !(extension === 'jpg' && suffix === 'jpeg'))) {
    throw invalid('The file extension must match its type.');
  }
  let bytes = Buffer.from(base64, 'base64');
  if (bytes.length > limit || bytes.toString('base64') !== base64) throw invalid('Invalid file or file exceeds 2 MB.');
  try {
    if (extension === 'pdf') await checkPdf(bytes);
    else {
      const image = sharp(bytes, { limitInputPixels: 16000000, failOn: 'warning' });
      const metadata = await image.metadata();
      if (metadata.format !== (extension === 'jpg' ? 'jpeg' : 'png') || metadata.pages > 1) {
        throw invalid('Choose a single JPEG or PNG image matching the file type.');
      }
      // Decode and re-encode photos to discard location tags and trailing content.
      image.rotate();
      if (productPhoto) image.resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true });
      bytes = await image.toBuffer();
    }
  } catch (error) {
    if (error.status === 400) throw error;
    throw invalid('This file could not be read. Use a valid, unlocked PDF, JPEG or PNG.');
  }
  if (bytes.length > limit) throw invalid('The processed image exceeds 2 MB. Choose a smaller image.');
  return { bytes, name: name.trim(), type, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
}

export async function storeFile(file, kind, actor, session) {
  if (!file) return undefined;
  const { bytes, ...info } = file;
  const [stored] = await Attachment.create([{ actor, kind, bytes }], { session });
  return { id: stored._id, ...info };
}

export async function removeFile(id, session) {
  await Attachment.deleteOne({ _id: id, kind: 'authorisation' }, { session });
}

export function installDownloads(app, requireAuth) {
  app.get('/api/v1/attachments/:id', requireAuth, async (req, res, next) => {
    try {
      const id = req.params.id;
      const missing = () => res.status(404).json({ error: { message: 'Attachment not found.' } });
      if (!mongoose.isObjectIdOrHexString(id)) return missing();
      const admin = req.auth.role === 'ADMIN';
      const incident = await mongoose.model('Incident').findOne({
        'attachment.id': id, ...(admin ? {} : { owner: req.auth.sub })
      }).select('attachment').lean();
      let info = incident?.attachment;
      if (!info && admin) {
        const supplier = await mongoose.model('Supplier').findOne({ 'authorisations.attachment.id': id })
          .select('authorisations.attachment').lean();
        info = supplier?.authorisations.find(doc => String(doc.attachment?.id) === id)?.attachment;
      }
      if (!info) return missing();
      const file = await Attachment.findOne({ _id: id, kind: incident ? 'incident' : 'authorisation' }).select('+bytes');
      if (!file) return missing();
      res.set({
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'Content-Disposition': 'attachment; filename="bloomguard-' + id + '.' + formats[info.type] + '"',
        'Content-Type': info.type
      });
      res.send(file.bytes);
    } catch (error) { next(error); }
  });
}

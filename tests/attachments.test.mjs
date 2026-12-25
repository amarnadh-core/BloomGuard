import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import { prepareFile } from '../server/src/attachments.js';

test('optional uploads reject oversized files, disguised types and unsafe names', async () => {
  assert.equal(await prepareFile(), null);
  const image = sharp({ create: { width: 8, height: 8, channels: 3, background: 'green' } });
  for (const format of ['jpeg', 'png']) {
    const bytes = await image.clone().toFormat(format).withExif({ IFD0: { Artist: 'fixture' } }).toBuffer();
    const upload = { name: 'photo.' + format, type: 'image/' + format, base64: bytes.toString('base64') };
    const result = await prepareFile(upload);
    assert.equal((await sharp(result.bytes).metadata()).exif, undefined);
    await assert.rejects(prepareFile({ ...upload, name: '../' + upload.name }), { status: 400 });
    await assert.rejects(prepareFile({ ...upload, name: 'fake.pdf', type: 'application/pdf' }), { status: 400 });
    await assert.rejects(prepareFile({ ...upload, base64: Buffer.alloc(2097153).toString('base64') }), { status: 400 });
  }
});

test('reject active PDFs', async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage();
  pdf.addJavaScript('test', 'void 0');
  const bytes = await pdf.save({ useObjectStreams: false });
  await assert.rejects(prepareFile({
    name: 'test.pdf', type: 'application/pdf', base64: Buffer.from(bytes).toString('base64')
  }), { status: 400 });
});

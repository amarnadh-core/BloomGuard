import test from 'node:test';
import assert from 'node:assert/strict';
import { categories, coverage, needsUpload } from '../shared/supplier-review.mjs';

const now = Date.parse('2030-01-01T00:00:00Z');
const expires = days => new Date(now + days * 86400000).toISOString();
const permit = { title: 'Demo', category: categories[0], reference: 'DEMO', status: 'APPROVED', expiresAt: expires(4) };

test('coverage respects suspension, expiry and overlapping renewals', () => {
  const supplier = { status: 'VERIFIED', authorisations: [permit, { ...permit, category: categories[1], expiresAt: expires(0) }] };
  const summary = coverage(supplier, now);
  assert.deepEqual(summary.cleared, [categories[0]]);
  assert.deepEqual(summary.expiring, [categories[0]]);
  assert.equal(summary.expired.length, 1);
  assert.equal(summary.missing.length, 2);
  supplier.authorisations.push({ ...permit, expiresAt: expires(60) });
  assert.deepEqual(coverage(supplier, now).expiring, []);
  assert.deepEqual(coverage({ ...supplier, status: 'SUSPENDED' }, now).cleared, []);
});

test('require evidence on new approvals and renewals while preserving existing references', () => {
  assert.ok(needsUpload(permit));
  assert.equal(needsUpload(permit, permit), false);
  assert.ok(needsUpload(permit, { ...permit, status: 'PENDING' }));
  const saved = { ...permit, attachment: { id: 'prior' } };
  assert.equal(needsUpload(permit, saved), false);
  assert.ok(needsUpload({ ...permit, reference: 'Changed', status: 'PENDING' }, saved));
  for (const change of [{ category: categories[1] }, { expiresAt: expires(60) }, { reference: 'NEW' }]) {
    assert.ok(needsUpload({ ...permit, ...change }, saved));
  }
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { reviewBasket, matchesReview } from '../shared/order-review.mjs';

const items = [
  { _id: 'a', supplierId: 'one', supplier: 'Meadow', packLabel: 'Small', price: 450, quantity: 2 },
  { _id: 'b', supplierId: 'two', supplier: 'Canopy', packLabel: 'Large', price: 790, quantity: 1 },
  { _id: 'c', supplierId: 'one', supplier: 'Meadow', packLabel: 'Trial', price: 10.25, quantity: 3 }
];

test('checkout groups by supplier and totals in paise', () => {
  const review = reviewBasket(items);
  assert.deepEqual(review.groups.map(group => group.subtotalPaise), [93075, 79000]);
  assert.equal(review.subtotalPaise, 172075);
});

test('checkout checks every offer once, regardless of supplier order', () => {
  const { lines } = reviewBasket(items);
  const splits = [{ items: [lines[1]] }, { items: [lines[2], lines[0]] }];
  assert.equal(matchesReview(lines, splits), true);
  for (const change of [{ unitPricePaise: 1 }, { quantity: 3 }, { packLabel: 'Changed' }, { offerId: 'b' }]) {
    assert.equal(matchesReview([{ ...lines[0], ...change }, ...lines.slice(1)], splits), false);
  }
  for (const invalid of [null, [], lines.slice(1), [...lines, lines[0]]]) {
    assert.equal(matchesReview(invalid, splits), false);
  }
});

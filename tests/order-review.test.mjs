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
  assert.deepEqual(review.groups.map(group => group.deliveryPaise), [5000, 5000]);
  assert.deepEqual(review.groups.map(group => group.totalPaise), [102979, 88200]);
  assert.equal(review.deliveryPaise, 10000);
  assert.equal(review.groups[0].items[1].taxPaise, 154);
  assert.equal(review.taxPaise, 9104);
  assert.equal(review.deliveryTaxPaise, 500);
  assert.equal(review.totalPaise, 191179);
});

test('delivery is charged once for the same supplier across quantities and packs', () => {
  const single = reviewBasket([items[0], items[2]]);
  assert.equal(single.deliveryPaise, 5000);
  assert.equal(single.totalPaise, 102979);
  assert.equal(reviewBasket([]).totalPaise, 0);
  const namesakes = reviewBasket([items[0], { ...items[1], supplier: items[0].supplier }]);
  assert.equal(namesakes.deliveryPaise, 10000);
});

test('checkout checks every offer once, regardless of supplier order', () => {
  const { lines } = reviewBasket(items);
  const splits = [{ supplierId: 'two', items: [lines[1]] }, { supplierId: 'one', items: [lines[2], lines[0]] }];
  assert.equal(matchesReview(lines, splits), true);
  for (const change of [{ supplierId: 'two' }, { unitPricePaise: 1 }, { quantity: 3 }, { packLabel: 'Changed' }, { offerId: 'b' }]) {
    assert.equal(matchesReview([{ ...lines[0], ...change }, ...lines.slice(1)], splits), false);
  }
  for (const invalid of [null, [], lines.slice(1), [...lines, lines[0]]]) {
    assert.equal(matchesReview(invalid, splits), false);
  }
});

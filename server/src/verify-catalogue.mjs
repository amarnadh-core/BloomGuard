import assert from 'node:assert/strict';
import { filterCatalogue, parseFilters } from '../../shared/catalogue.mjs';
const products = [
  { _id: 'p1', name: 'Alpha trap', category: 'PHEROMONE_TRAP', targetPests: ['Demo pest'], offers: [
    { _id: 'a', supplierId: 's1', supplier: 'Supplier One', packLabel: '5 traps', price: 100, minOrderQuantity: 1, availablePacks: 0 },
    { _id: 'b', supplierId: 's2', supplier: 'Supplier Two', packLabel: '10 traps', price: 300, minOrderQuantity: 2, availablePacks: 1 }
  ] },
  { _id: 'p2', name: 'Beta mites', category: 'PREDATOR_MITE', targetPests: ['Another pest'], offers: [
    { _id: 'c', supplierId: 's2', supplier: 'Supplier Two', packLabel: 'Demo pack', price: 200, minOrderQuantity: 1, availablePacks: 5 }
  ] }
];
const search = query => filterCatalogue(products, parseFilters(query));
assert.equal(search({ supplier: 's2', maxPrice: '150' }).length, 0);
assert.deepEqual(search({ inStock: 'true' }).map(p => p._id), ['p2']);
assert.equal(search({ category: 'PHEROMONE_TRAP', inStock: 'true' }).length, 0);
assert.equal(search({ q: 'supplier one' })[0].offers.length, 1);
assert.equal(search({ q: 'DEMO PEST' })[0]._id, 'p1');
assert.equal(search({ pest: 'Another pest' })[0]._id, 'p2');
assert.equal(search({ minPrice: '100', maxPrice: '100' })[0].offers[0]._id, 'a');
assert.deepEqual(search({ sort: 'price-desc' }).map(p => p._id), ['p2', 'p1']);
assert.deepEqual(search({ supplier: 's2', sort: 'price-desc' }).map(p => p._id), ['p1', 'p2']);
assert.throws(() => parseFilters({ minPrice: '-1' }));
assert.throws(() => parseFilters({ q: ['invalid'] }));
assert.throws(() => parseFilters({ minPrice: 'Infinity' }));
assert.throws(() => parseFilters({ minPrice: '10', maxPrice: '2' }));
assert.throws(() => parseFilters({ sort: 'unsupported' }));
assert.equal(products[0].offers.length, 2, 'Filtering must not mutate source catalogue');
console.log('PASS: combined offer filters, stock versus MOQ, literal search, price boundaries, sorting, invalid inputs and non-mutation.');

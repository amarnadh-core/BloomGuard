import test from 'node:test';
import assert from 'node:assert/strict';
import { qualityDetails } from '../shared/quality.mjs';

test('quality details stay optional and follow the delivered category and quantity', () => {
  assert.deepEqual(qualityDetails('LEGACY'), {});
  assert.deepEqual(qualityDetails('PREDATOR_MITE', '', '', 1), {});
  assert.deepEqual(qualityDetails('TRICHOGRAMMA_CARD', 'Cards torn', 1, 2),
    { condition: 'Cards torn', affectedPacks: 1 });
  assert.equal(qualityDetails('PHEROMONE_TRAP', 'Trap broken').condition, 'Trap broken');
  assert.throws(() => qualityDetails('PREDATOR_MITE', 'Trap broken'));
  for (const count of [0, -1, 1.5, '2', 3, null]) {
    assert.throws(() => qualityDetails('PREDATOR_MITE', '', count, 2));
  }
});

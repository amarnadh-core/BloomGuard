import test from 'node:test';
import assert from 'node:assert/strict';
import { qualityDetails } from '../shared/quality.mjs';
import { canReport, nextStep } from '../shared/claim-window.mjs';

test('each delivered shipment gets a separate 48-hour demo window', () => {
  const first = new Date('2030-01-01T00:00:00Z');
  const second = new Date('2030-01-02T00:00:00Z');
  const now = Date.parse('2030-01-03T00:00:00Z');
  assert.equal(canReport(first, now - 1), true);
  assert.equal(canReport(first, now), false);
  assert.equal(canReport(second, now), true);
  assert.equal(canReport(null, now), false);
  assert.match(nextStep({ status: 'RESOLVED', outcome: 'REFUND_RECOMMENDED' }), /No refund/);
  assert.match(nextStep({ status: 'RESOLVED', outcome: 'REJECTED' }), /decision/);
});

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

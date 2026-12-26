import test from 'node:test';
import assert from 'node:assert/strict';
test('E02 controlled failure - never merge', () => assert.fail('Intentional E02 regression'));
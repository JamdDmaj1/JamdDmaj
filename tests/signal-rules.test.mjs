import test from 'node:test';
import assert from 'node:assert/strict';
import {buildSignalEntry, buildSignalLevels} from '../lib/futures-signal-rules.js';
test('pullback entry stays positive for very low-priced contracts', () => {
  const entry = buildSignalEntry({price: 0.0007141, adx: 50, atrDistance: 0.04, direction: 1});
  assert.ok(entry.entry > 0);
  assert.ok(entry.entry < 0.0007141);
});
test('levels remain positive after the corrected entry', () => {
  const entry = buildSignalEntry({price: 0.0007141, adx: 50, atrDistance: 0.04, direction: 1});
  const levels = buildSignalLevels({entry: entry.entry, atrDistance: 0.04, leverage: 2});
  assert.ok(entry.entry * (1 - levels.slDistance) > 0);
  assert.ok(entry.entry * (1 + levels.tpDistance) > 0);
});

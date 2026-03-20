const test = require('node:test');
const assert = require('node:assert/strict');

const { distanceMeters, parseLatLon } = require('../src/common/geo');

test('distanceMeters is zero for identical points', () => {
  const d = distanceMeters(52.0, 5.0, 52.0, 5.0);
  assert.ok(d < 0.001);
});

test('distanceMeters computes reasonable earth distance', () => {
  const d = distanceMeters(52.370216, 4.895168, 51.924419, 4.477733);
  assert.ok(d > 50000);
  assert.ok(d < 70000);
});

test('parseLatLon accepts valid ranges and numeric strings', () => {
  const parsed = parseLatLon({ latitude: '52.1', longitude: '4.3' });
  assert.deepEqual(parsed, { lat: 52.1, lon: 4.3 });
});

test('parseLatLon rejects invalid range and missing data', () => {
  assert.equal(parseLatLon({ latitude: 200, longitude: 4 }), null);
  assert.equal(parseLatLon({ latitude: 40 }), null);
  assert.equal(parseLatLon({ latitude: 'x', longitude: 4 }), null);
});

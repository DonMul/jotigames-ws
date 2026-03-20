const test = require('node:test');
const assert = require('node:assert/strict');

const { validateIncomingMessage, createAck, createError, createEvent } = require('../src/core/message');

test('validateIncomingMessage rejects non-object payload', () => {
  const result = validateIncomingMessage(null);
  assert.equal(result.ok, false);
  assert.equal(result.error, 'invalid_format');
});

test('validateIncomingMessage rejects missing command', () => {
  const result = validateIncomingMessage({ payload: {} });
  assert.equal(result.ok, false);
  assert.equal(result.error, 'missing_command');
});

test('validateIncomingMessage normalizes command and default fields', () => {
  const result = validateIncomingMessage({ command: '  team.list  ' });
  assert.equal(result.ok, true);
  assert.equal(result.message.command, 'team.list');
  assert.deepEqual(result.message.payload, {});
  assert.deepEqual(result.message.meta, {});
  assert.ok(typeof result.message.ts === 'string');
});

test('validateIncomingMessage rejects array payload', () => {
  const result = validateIncomingMessage({ command: 'x', payload: [] });
  assert.equal(result.ok, false);
  assert.equal(result.error, 'invalid_payload');
});

test('createAck/createError/createEvent return expected envelope shape', () => {
  const ack = createAck({}, 'team.location.update', { ok: true });
  assert.equal(ack.type, 'ack');
  assert.equal(ack.command, 'team.location.update');
  assert.deepEqual(ack.payload, { ok: true });

  const error = createError({}, 'team.location.update', 'forbidden', { reason: 'role' });
  assert.equal(error.type, 'error');
  assert.equal(error.command, 'team.location.update');
  assert.equal(error.error.code, 'forbidden');
  assert.deepEqual(error.error.details, { reason: 'role' });

  const event = createEvent('team.location.updated', { teamId: 't1' }, 'game:g1:admins');
  assert.equal(event.type, 'event');
  assert.equal(event.command, 'team.location.updated');
  assert.equal(event.channel, 'game:g1:admins');
  assert.deepEqual(event.payload, { teamId: 't1' });
});

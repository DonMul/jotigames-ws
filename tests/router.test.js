const test = require('node:test');
const assert = require('node:assert/strict');

const { CommandRouter } = require('../src/core/router');

test('register and has/listCommands work', () => {
  const router = new CommandRouter();
  router.register('a.command', async () => ({ ok: true }));
  router.register('b.command', async () => ({ ok: true }));

  assert.equal(router.has('a.command'), true);
  assert.equal(router.has('missing.command'), false);
  assert.deepEqual(router.listCommands(), ['a.command', 'b.command']);
});

test('register rejects duplicate command handlers', () => {
  const router = new CommandRouter();
  router.register('dup.command', async () => ({ ok: true }));

  assert.throws(() => {
    router.register('dup.command', async () => ({ ok: true }));
  }, /already exists/);
});

test('dispatch returns unknown_command when handler not found', async () => {
  const router = new CommandRouter();
  const result = await router.dispatch('missing.command', {});

  assert.equal(result.ok, false);
  assert.equal(result.code, 'unknown_command');
  assert.deepEqual(result.details, { command: 'missing.command' });
});

test('dispatch invokes registered handler', async () => {
  const router = new CommandRouter();
  router.register('team.list', async ({ value }) => ({ ok: true, value }));

  const result = await router.dispatch('team.list', { value: 42 });
  assert.deepEqual(result, { ok: true, value: 42 });
});

const test = require('node:test');
const assert = require('node:assert/strict');

const { PubSub } = require('../src/core/pubsub');

function makeConnection(id, open = true) {
  const sent = [];
  const socket = {
    OPEN: 1,
    readyState: open ? 1 : 0,
    send: (raw) => sent.push(raw),
  };

  return {
    id,
    channels: new Set(),
    socket,
    sent,
  };
}

test('subscribe/unsubscribe/unsubscribeAll manage channels', () => {
  const pubsub = new PubSub();
  const c1 = makeConnection('c1');
  const c2 = makeConnection('c2');

  assert.equal(pubsub.subscribe('game:g1:admins', c1), 1);
  assert.equal(pubsub.subscribe('game:g1:admins', c2), 2);
  assert.equal(c1.channels.has('game:g1:admins'), true);

  assert.equal(pubsub.unsubscribe('game:g1:admins', c1), 1);
  assert.equal(c1.channels.has('game:g1:admins'), false);

  pubsub.unsubscribeAll(c2);
  assert.equal(c2.channels.size, 0);
});

test('publish sends only to open sockets and can exclude connection', () => {
  const pubsub = new PubSub();
  const c1 = makeConnection('c1', true);
  const c2 = makeConnection('c2', false);
  const c3 = makeConnection('c3', true);

  pubsub.subscribe('game:g1:admins', c1);
  pubsub.subscribe('game:g1:admins', c2);
  pubsub.subscribe('game:g1:admins', c3);

  const event = { type: 'event', command: 'team.updated', payload: { teamId: 't1' } };
  const sent = pubsub.publish('game:g1:admins', event, { excludeConnectionId: 'c3' });

  assert.equal(sent, 1);
  assert.equal(c1.sent.length, 1);
  assert.equal(c2.sent.length, 0);
  assert.equal(c3.sent.length, 0);

  const parsed = JSON.parse(c1.sent[0]);
  assert.equal(parsed.command, 'team.updated');
});

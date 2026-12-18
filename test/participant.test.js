'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function participant(saved = {}) {
  let stored = JSON.stringify(saved);
  const elements = new Map();
  const handlers = new Map();
  const sent = [];
  function element(id) {
    if (!elements.has(id)) {
      elements.set(id, {
        value: '', textContent: '', hidden: false, disabled: false,
        addEventListener(event, handler) { this[event] = handler; },
      });
    }
    return elements.get(id);
  }
  const socket = {
    on: (event, handler) => handlers.set(event, handler),
    emit: (event, payload, ack) => sent.push({ event, payload, ack }),
  };
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, '..', 'public', 'participant.js'), 'utf8'),
    {
      document: { getElementById: element, querySelectorAll: () => [] },
      window: { crypto: { randomUUID: () => 'new-player-id' } },
      localStorage: {
        getItem: () => stored,
        setItem: (key, value) => { stored = value; },
      },
      io: () => socket,
    },
  );
  return {
    element, sent,
    receive: (event, payload) => handlers.get(event)(payload),
    saved: () => JSON.parse(stored),
    submit(name) {
      element('name-input').value = name;
      element('join-form').submit({ preventDefault() {} });
    },
  };
}

test('a restart clears a saved nickname before it can automatically rejoin', () => {
  const page = participant({ id: 'player-123', name: 'Buddy', sessionId: 'old-game' });
  page.receive('connect');
  page.submit('Buddy');
  assert.equal(page.sent.length, 0);
  page.receive('game:session', 'new-game');
  assert.equal(page.sent.length, 0);
  assert.equal(page.saved().name, undefined);
  assert.equal(page.element('view-join').hidden, false);
  assert.equal(page.element('name-input').value, '');
  page.submit('Jovie');
  assert.equal(page.sent[0].payload.name, 'Jovie');
  page.sent[0].ack({ ok: true, name: 'Jovie' });
  assert.equal(page.saved().sessionId, 'new-game');
  assert.equal(page.element('view-lobby').hidden, false);
});

test('refreshes and reconnects rejoin only the same game', () => {
  const page = participant({ id: 'player-123', name: 'Buddy', sessionId: 'same-game' });
  page.receive('connect');
  assert.equal(page.sent.length, 0);
  page.receive('game:session', 'same-game');
  assert.equal(page.sent[0].payload.name, 'Buddy');
  page.sent[0].ack({ ok: true, name: 'Buddy' });
  page.receive('disconnect');
  page.receive('connect');
  assert.equal(page.sent.length, 1);
  page.receive('game:session', 'same-game');
  assert.equal(page.sent[1].payload.name, 'Buddy');
});

test('soft resets clear connected and disconnected pages and ignore old join acknowledgments', () => {
  for (const disconnected of [false, true]) {
    const page = participant({ id: 'player-123', name: 'Buddy', sessionId: 'before-reset' });
    page.receive('game:session', 'before-reset');
    if (disconnected) {
      page.receive('disconnect');
      page.receive('connect');
    }
    page.receive('game:session', 'after-reset');
    page.sent[0].ack({ ok: true, name: 'Buddy' });
    assert.equal(page.saved().name, undefined);
    assert.equal(page.sent.length, 1);
    assert.equal(page.element('view-join').hidden, false);
    assert.equal(page.element('join-btn').disabled, false);
  }
});

test('legacy saved nicknames without a game session require a fresh join', () => {
  const page = participant({ id: 'player-123', name: 'Buddy' });
  page.receive('game:session', 'current-game');
  assert.equal(page.sent.length, 0);
  assert.equal(page.saved().name, undefined);
  assert.equal(page.element('view-join').hidden, false);
});

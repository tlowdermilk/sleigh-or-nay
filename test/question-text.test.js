'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function renderer() {
  const classes = new Set();
  const target = {
    children: [],
    classList: {
      toggle(name, enabled) {
        if (enabled) classes.add(name);
        else classes.delete(name);
      },
    },
    replaceChildren(...nodes) { this.children = nodes; },
  };
  const context = {
    window: {},
    document: {
      createTextNode: (textContent) => ({ nodeName: '#text', textContent }),
      createElement: (nodeName) => ({ nodeName, textContent: '' }),
    },
  };
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, '..', 'public', 'question-text.js'), 'utf8'),
    context,
  );
  return { render: (text) => context.window.QuestionText.render(target, text), target, classes };
}

test('question text renders multiple bold spans and preserves surrounding text', () => {
  const { render, target, classes } = renderer();
  render('Best gift **given** or **received**?');
  assert.deepEqual(target.children, [
    { nodeName: '#text', textContent: 'Best gift ' },
    { nodeName: 'strong', textContent: 'given' },
    { nodeName: '#text', textContent: ' or ' },
    { nodeName: 'strong', textContent: 'received' },
    { nodeName: '#text', textContent: '?' },
  ]);
  assert.equal(classes.has('has-emphasis'), true);
});

test('plain text replaces previous formatting and unmatched markers remain literal', () => {
  const { render, target, classes } = renderer();
  render('**Bold**');
  render('Plain *text* and **unclosed');
  assert.deepEqual(target.children, [
    { nodeName: '#text', textContent: 'Plain *text* and **unclosed' },
  ]);
  assert.equal(classes.has('has-emphasis'), false);
  render('Empty **** markers');
  assert.deepEqual(target.children, [{ nodeName: '#text', textContent: 'Empty **** markers' }]);
});

test('HTML is kept as text, even inside bold markers', () => {
  const { render, target } = renderer();
  render('<img src=x onerror=alert(1)> **<script>alert(1)</script>** & friends');
  assert.deepEqual(target.children, [
    { nodeName: '#text', textContent: '<img src=x onerror=alert(1)> ' },
    { nodeName: 'strong', textContent: '<script>alert(1)</script>' },
    { nodeName: '#text', textContent: ' & friends' },
  ]);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Game, validateQuestions, normalizeName, MAX_NAME_LENGTH } = require('../src/game');

const QUESTIONS = [
  { prompt: 'Is Die Hard a Christmas movie?', options: ['Yes', 'No'] },
  { prompt: 'Real or artificial tree?', options: ['Real', 'Artificial'] },
];

const ALICE = 'alice-id-0001';
const BOB = 'bob-id-000002';
const CAROL = 'carol-id-0003';

function newGame(...players) {
  const game = new Game(QUESTIONS);
  for (const [id, name] of players) {
    assert.equal(game.join(id, name).ok, true);
    game.attach(id);
  }
  return game;
}

test('validateQuestions rejects malformed questions', () => {
  assert.throws(() => validateQuestions([]), /non-empty array/);
  assert.throws(() => validateQuestions([{ prompt: '', options: ['a', 'b'] }]), /prompt/);
  assert.throws(() => validateQuestions([{ prompt: 'Q', options: ['only one'] }]), /exactly 2/);
  assert.throws(() => validateQuestions([{ prompt: 'Q', options: ['a', 'b', 'c'] }]), /exactly 2/);
  assert.throws(() => validateQuestions([{ prompt: 'Q', options: ['a', ' '] }]), /exactly 2/);
});

test('names are trimmed, whitespace-collapsed, and length-limited', () => {
  assert.equal(normalizeName('  Jolly \n  Elf  '), 'Jolly Elf');
  assert.equal(normalizeName('x'.repeat(100)).length, MAX_NAME_LENGTH);
  assert.equal(normalizeName('   '), '');
  assert.equal(normalizeName(42), '');
});

test('open questions are normalized and malformed or ambiguous entries are rejected', () => {
  assert.deepEqual(validateQuestions([...QUESTIONS, { open: '  Tell us a story!  ' }]), [
    ...QUESTIONS,
    { type: 'open', prompt: 'Tell us a story!' },
  ]);
  for (const open of ['', '  ', null, 42]) {
    assert.throws(() => validateQuestions([{ open }]), /"open" must be a non-empty string/);
  }
  assert.throws(() => validateQuestions([{ open: 'Q', prompt: 'Q' }]), /cannot be combined/);
  assert.throws(() => validateQuestions([{ open: 'Q', options: ['A', 'B'] }]), /cannot be combined/);
});

test('open rounds display without voting or results and preserve adjacent voting rounds', () => {
  const game = new Game([QUESTIONS[0], { open: 'Tell us a story!' }, QUESTIONS[1]]);
  game.join(ALICE, 'Alice');
  game.attach(ALICE);
  game.next();
  game.vote(ALICE, 0, 1);
  game.reveal();
  game.next();

  const expected = { phase: 'question', index: 1, total: 3, type: 'open', prompt: 'Tell us a story!' };
  assert.deepEqual(game.participantState(ALICE), expected);
  assert.deepEqual(game.hostState(), { ...expected, participants: ['Alice'] });
  assert.deepEqual(game.vote(ALICE, 1, 0), {
    ok: false,
    error: 'This is a conversation question. No voting on this one.',
  });
  assert.equal(game.reveal(), false);
  assert.equal(game.rounds[1].votes.size, 0);
  assert.equal(game.rounds[1].revealed, false);

  game.prev();
  assert.equal(game.participantState(ALICE).myVote, 1);
  assert.equal(game.hostState().revealed, true);
  game.next();
  game.next();
  assert.equal(game.vote(ALICE, 2, 0).ok, true);
  assert.equal(game.reveal(), true);
  assert.equal(game.hostState().results.total, 1);
});

test('a conversation-only game can finish, revisit its last question, and reset', () => {
  const game = new Game([{ open: 'Tell us a story!' }]);
  game.next();
  assert.equal(game.hostState().type, 'open');
  game.next();
  assert.equal(game.phase, 'finished');
  game.prev();
  assert.equal(game.hostState().type, 'open');
  game.reset();
  assert.equal(game.phase, 'lobby');
});

test('duplicate nicknames are rejected case-insensitively, but the same id can rejoin', () => {
  const game = newGame([ALICE, 'Alice']);
  assert.equal(game.join(BOB, 'ALICE').ok, false);
  assert.deepEqual(game.join(ALICE, 'Alice'), { ok: true, name: 'Alice' });
  assert.equal(game.join(BOB, '  ').ok, false);
  assert.equal(game.join('bad id!', 'Bob').ok, false);
});

test('votes are rejected in the lobby and for questions other than the current one', () => {
  const game = newGame([ALICE, 'Alice']);
  assert.equal(game.vote(ALICE, 0, 0).ok, false);
  game.next();
  assert.equal(game.vote(ALICE, 1, 0).ok, false, 'cannot skip ahead');
  assert.equal(game.vote(ALICE, 0, 2).ok, false, 'invalid option');
  assert.equal(game.vote('unknown-id-1', 0, 0).ok, false, 'must join first');
  assert.equal(game.vote(ALICE, 0, 1).ok, true);
});

test('participants can change their vote until reveal, then votes are locked', () => {
  const game = newGame([ALICE, 'Alice']);
  game.next();
  game.vote(ALICE, 0, 0);
  game.vote(ALICE, 0, 1);
  assert.equal(game.participantState(ALICE).myVote, 1);
  assert.equal(game.reveal(), true);
  assert.equal(game.vote(ALICE, 0, 0).ok, false);
  assert.equal(game.participantState(ALICE).myVote, 1);
  assert.equal(game.participantState(ALICE).locked, true);
  assert.equal(game.reveal(), false, 'already revealed');
});

test('next/prev respect bounds and keep per-question votes and reveal state', () => {
  const game = newGame([ALICE, 'Alice']);
  assert.equal(game.prev(), false);
  assert.equal(game.phase, 'lobby');
  assert.equal(game.reveal(), false, 'cannot reveal in lobby');

  game.next();
  game.vote(ALICE, 0, 1);
  game.reveal();
  game.next();
  assert.equal(game.participantState(ALICE).myVote, null);
  assert.equal(game.participantState(ALICE).locked, false);

  game.next();
  assert.equal(game.phase, 'finished');
  assert.equal(game.next(), false);
  assert.equal(game.reveal(), false, 'cannot reveal when finished');

  game.prev();
  game.prev();
  assert.equal(game.currentIndex, 0);
  assert.equal(game.participantState(ALICE).myVote, 1);
  assert.equal(game.hostState().revealed, true);
});

test('participant state never exposes other votes or results', () => {
  const game = newGame([ALICE, 'Alice'], [BOB, 'Bob']);
  game.next();
  game.vote(BOB, 0, 0);
  game.reveal();
  const state = game.participantState(ALICE);
  assert.equal(state.myVote, null);
  assert.equal('results' in state, false);
  assert.equal('votedNames' in state, false);
});

test('host sees who voted (not their choice) before reveal, and a voter count including disconnected voters', () => {
  const game = newGame([ALICE, 'Alice'], [BOB, 'Bob'], [CAROL, 'Carol']);
  game.next();
  game.vote(BOB, 0, 1);
  game.vote(ALICE, 0, 0);
  game.detach(BOB);

  const state = game.hostState();
  assert.deepEqual(state.votedNames, ['Bob', 'Alice']);
  assert.equal(state.votedCount, 2);
  assert.equal(state.participantCount, 3);
  assert.deepEqual(state.participants, ['Alice', 'Carol']);
  assert.equal('results' in state, false);
});

test('results include tallies, percentages, sorted names, and a winner', () => {
  const game = newGame([ALICE, 'Alice'], [BOB, 'bob'], [CAROL, 'Carol']);
  game.next();
  game.vote(CAROL, 0, 0);
  game.vote(ALICE, 0, 0);
  game.vote(BOB, 0, 1);
  game.reveal();
  assert.deepEqual(game.hostState().results, {
    counts: [2, 1],
    percents: [67, 33],
    names: [['Alice', 'Carol'], ['bob']],
    total: 3,
    winner: 0,
  });
});

test('results report ties and empty rounds with no winner', () => {
  const game = newGame([ALICE, 'Alice'], [BOB, 'Bob']);
  game.next();
  game.vote(ALICE, 0, 0);
  game.vote(BOB, 0, 1);
  game.reveal();
  assert.equal(game.hostState().results.winner, null);
  assert.deepEqual(game.hostState().results.percents, [50, 50]);

  game.next();
  game.reveal();
  assert.deepEqual(game.hostState().results, {
    counts: [0, 0],
    percents: [0, 0],
    names: [[], []],
    total: 0,
    winner: null,
  });
});

test('reset returns to an empty lobby and frees nicknames', () => {
  const game = newGame([ALICE, 'Alice'], [BOB, 'Bob']);
  game.next();
  game.vote(ALICE, 0, 1);
  game.reveal();
  game.reset();
  assert.equal(game.phase, 'lobby');
  assert.deepEqual(game.hostState().participants, []);
  assert.equal(game.join(CAROL, 'alice').ok, true);
  game.next();
  assert.equal(game.hostState().revealed, false);
  assert.equal(game.hostState().votedCount, 0);
});

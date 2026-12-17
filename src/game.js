'use strict';

const MAX_NAME_LENGTH = 24;
const ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

function fail(error) {
  return { ok: false, error };
}

function validateQuestions(questions) {
  if (!Array.isArray(questions) || questions.length === 0) {
    throw new Error('questions must be a non-empty array');
  }
  return questions.map((q, i) => {
    const where = `Question ${i + 1}`;
    if (q && Object.hasOwn(q, 'open')) {
      if (typeof q.open !== 'string' || !q.open.trim()) {
        throw new Error(`${where}: "open" must be a non-empty string`);
      }
      if (Object.hasOwn(q, 'prompt') || Object.hasOwn(q, 'options')) {
        throw new Error(`${where}: "open" cannot be combined with "prompt" or "options"`);
      }
      return { type: 'open', prompt: q.open.trim() };
    }
    if (!q || typeof q.prompt !== 'string' || !q.prompt.trim()) {
      throw new Error(`${where}: "prompt" must be a non-empty string`);
    }
    if (
      !Array.isArray(q.options) ||
      q.options.length !== 2 ||
      q.options.some((o) => typeof o !== 'string' || !o.trim())
    ) {
      throw new Error(`${where}: "options" must be exactly 2 non-empty strings`);
    }
    return { prompt: q.prompt.trim(), options: q.options.map((o) => o.trim()) };
  });
}

function normalizeName(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  // Slice by code points so emoji aren't split in half.
  return Array.from(cleaned).slice(0, MAX_NAME_LENGTH).join('').trim();
}

function isValidId(id) {
  return typeof id === 'string' && ID_PATTERN.test(id);
}

class Game {
  constructor(questions) {
    this.questions = validateQuestions(questions);
    this.reset();
  }

  // Back to an empty lobby: forgets every participant, vote, and reveal.
  reset() {
    this.currentIndex = -1;
    this.rounds = this.questions.map(() => ({ votes: new Map(), revealed: false }));
    this.participants = new Map();
  }

  get total() {
    return this.questions.length;
  }

  get phase() {
    if (this.currentIndex < 0) return 'lobby';
    if (this.currentIndex >= this.total) return 'finished';
    return 'question';
  }

  join(id, rawName) {
    if (!isValidId(id)) return fail('Invalid participant id.');
    const name = normalizeName(rawName);
    if (!name) return fail('Please enter a name.');
    const key = name.toLocaleLowerCase();
    for (const [otherId, p] of this.participants) {
      if (otherId !== id && p.name.toLocaleLowerCase() === key) {
        return fail('That name is taken. Try another!');
      }
    }
    const existing = this.participants.get(id);
    if (existing) existing.name = name;
    else this.participants.set(id, { name, connections: 0 });
    return { ok: true, name };
  }

  attach(id) {
    const p = this.participants.get(id);
    if (p) p.connections += 1;
  }

  detach(id) {
    const p = this.participants.get(id);
    if (p && p.connections > 0) p.connections -= 1;
  }

  vote(id, questionIndex, option) {
    if (!this.participants.has(id)) return fail('Join the game first.');
    if (this.phase !== 'question' || questionIndex !== this.currentIndex) {
      return fail('That question is not open.');
    }
    if (this.questions[this.currentIndex].type === 'open') {
      return fail('This is a conversation question. No voting on this one.');
    }
    const round = this.rounds[this.currentIndex];
    if (round.revealed) return fail('Voting is closed for this question.');
    if (option !== 0 && option !== 1) return fail('Invalid option.');
    round.votes.set(id, option);
    return { ok: true };
  }

  next() {
    if (this.currentIndex >= this.total) return false;
    this.currentIndex += 1;
    return true;
  }

  prev() {
    if (this.currentIndex <= -1) return false;
    this.currentIndex -= 1;
    return true;
  }

  reveal() {
    if (this.phase !== 'question') return false;
    if (this.questions[this.currentIndex].type === 'open') return false;
    const round = this.rounds[this.currentIndex];
    if (round.revealed) return false;
    round.revealed = true;
    return true;
  }

  // Personalized view for one participant. Never includes anyone else's votes.
  participantState(id) {
    const state = { phase: this.phase, index: this.currentIndex, total: this.total };
    if (state.phase !== 'question') return state;
    const q = this.questions[this.currentIndex];
    if (q.type === 'open') return { ...state, type: 'open', prompt: q.prompt };
    const round = this.rounds[this.currentIndex];
    return {
      ...state,
      prompt: q.prompt,
      options: [...q.options],
      myVote: round.votes.has(id) ? round.votes.get(id) : null,
      locked: round.revealed,
    };
  }

  hostState() {
    const participants = [...this.participants.values()]
      .filter((p) => p.connections > 0)
      .map((p) => p.name);
    const state = { phase: this.phase, index: this.currentIndex, total: this.total, participants };
    if (state.phase !== 'question') return state;

    const q = this.questions[this.currentIndex];
    if (q.type === 'open') return { ...state, type: 'open', prompt: q.prompt };
    const round = this.rounds[this.currentIndex];
    const votedIds = [...round.votes.keys()];
    const eligible = new Set(votedIds);
    for (const [id, p] of this.participants) if (p.connections > 0) eligible.add(id);

    Object.assign(state, {
      prompt: q.prompt,
      options: [...q.options],
      revealed: round.revealed,
      votedNames: votedIds.map((id) => this.participants.get(id).name),
      votedCount: votedIds.length,
      participantCount: eligible.size,
    });
    if (round.revealed) state.results = this.results(this.currentIndex);
    return state;
  }

  results(index) {
    const round = this.rounds[index];
    const names = [[], []];
    for (const [id, option] of round.votes) names[option].push(this.participants.get(id).name);
    for (const list of names) list.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
    const counts = names.map((list) => list.length);
    const total = counts[0] + counts[1];
    const first = total ? Math.round((counts[0] / total) * 100) : 0;
    return {
      counts,
      percents: total ? [first, 100 - first] : [0, 0],
      names,
      total,
      winner: counts[0] === counts[1] ? null : counts[0] > counts[1] ? 0 : 1,
    };
  }
}

module.exports = { Game, validateQuestions, normalizeName, isValidId, MAX_NAME_LENGTH };

(() => {
  const STORAGE_KEY = 'sleigh-or-nay:player';
  const VIEWS = ['connecting', 'join', 'lobby', 'question', 'locked', 'finished'];
  const $ = (id) => document.getElementById(id);
  const voteButtons = [...document.querySelectorAll('.vote-btn')];

  function loadPlayer() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
    } catch {
      return {};
    }
  }

  function savePlayer() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(player));
    } catch {
      // Storage can be unavailable (e.g. strict privacy modes); the game still works for this tab.
    }
  }

  function newId() {
    if (window.crypto.randomUUID) return window.crypto.randomUUID();
    const bytes = window.crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  const player = loadPlayer();
  if (typeof player.id !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(player.id)) player.id = newId();
  savePlayer();

  let joined = false;
  let joining = false;
  let pendingName = '';
  let state = null;
  let sessionReady = false;
  $('join-btn').disabled = true;

  function show(view) {
    for (const v of VIEWS) $(`view-${v}`).hidden = v !== view;
  }

  function render() {
    for (const el of document.querySelectorAll('.player-name')) el.textContent = player.name || pendingName;

    if (!joined) {
      show(joining ? 'connecting' : 'join');
      return;
    }
    if (!state || state.phase === 'lobby') return show('lobby');
    if (state.phase === 'finished') return show('finished');

    if (state.locked) {
      $('locked-vote').textContent =
        state.myVote === null ? "You didn't vote on this one." : `You voted: ${state.options[state.myVote]}`;
      return show('locked');
    }

    $('q-number').textContent = `Question ${state.index + 1} of ${state.total}`;
    QuestionText.render($('q-prompt'), state.prompt);
    const isOpen = state.type === 'open';
    $('open-hint').hidden = !isOpen;
    $('vote-options').hidden = isOpen;
    $('vote-hint').hidden = isOpen;
    $('vote-error').hidden = isOpen;
    if (isOpen) return show('question');
    voteButtons.forEach((btn, i) => {
      btn.textContent = state.options[i];
      btn.classList.toggle('selected', state.myVote === i);
      btn.setAttribute('aria-pressed', String(state.myVote === i));
    });
    show('question');
  }

  const socket = io();

  function join(name) {
    const sessionId = player.sessionId;
    joining = true;
    pendingName = name;
    $('join-btn').disabled = true;
    render();
    socket.emit('join', { id: player.id, name }, (res) => {
      if (player.sessionId !== sessionId) return;
      joining = false;
      $('join-btn').disabled = false;
      if (res && res.ok) {
        joined = true;
        player.name = res.name;
        $('join-error').textContent = '';
      } else {
        joined = false;
        delete player.name;
        $('name-input').value = name;
        $('join-error').textContent = (res && res.error) || 'Could not join. Please try again.';
      }
      savePlayer();
      render();
    });
  }

  $('join-form').addEventListener('submit', (event) => {
    event.preventDefault();
    if (!sessionReady) return;
    const name = $('name-input').value.trim();
    if (!name) {
      $('join-error').textContent = 'Please enter a name.';
      return;
    }
    join(name);
  });

  voteButtons.forEach((btn, option) => {
    btn.addEventListener('click', () => {
      if (!state || state.phase !== 'question' || state.type === 'open' || state.locked) return;
      state.myVote = option;
      $('vote-error').textContent = '';
      render();
      socket.emit('vote', { questionIndex: state.index, option }, (res) => {
        if (!res || !res.ok) $('vote-error').textContent = (res && res.error) || 'Vote not counted. Try again.';
      });
    });
  });

  socket.on('connect', () => {
    $('banner').hidden = true;
  });

  socket.on('disconnect', () => {
    $('banner').hidden = false;
    sessionReady = false;
    $('join-btn').disabled = true;
  });

  socket.on('game:session', (sessionId) => {
    if (player.sessionId !== sessionId) {
      delete player.name;
      player.sessionId = sessionId;
      savePlayer();
      joined = false;
      joining = false;
      pendingName = '';
      state = null;
      $('name-input').value = '';
      $('join-error').textContent = '';
      $('vote-error').textContent = '';
    }
    sessionReady = true;
    $('join-btn').disabled = false;
    if (player.name) return join(player.name);
    render();
  });

  socket.on('state', (next) => {
    state = next;
    render();
  });

  joining = Boolean(player.name);
  render();
})();

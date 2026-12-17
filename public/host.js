(() => {
  const KEY_STORAGE = 'sleigh-or-nay:host-key';
  const SOUND_STORAGE = 'sleigh-or-nay:sound';
  const DRUMROLL_MS = 2200;
  const $ = (id) => document.getElementById(id);
  const cards = [...document.querySelectorAll('.option-card')];

  // Move the key out of the address bar so it isn't visible while screen sharing.
  const params = new URLSearchParams(window.location.search);
  if (params.has('key')) {
    const urlKey = params.get('key');
    if (urlKey) sessionStorage.setItem(KEY_STORAGE, urlKey);
    params.delete('key');
    const query = params.toString();
    window.history.replaceState(null, '', window.location.pathname + (query ? `?${query}` : '') + window.location.hash);
  }

  let socket = null;
  let state = null;
  let rendered = { index: null, revealed: false };
  let drumrolling = false;
  let soundOn = localStorage.getItem(SOUND_STORAGE) !== 'off';

  function showKeyPrompt(error) {
    $('stage').hidden = true;
    $('controls').hidden = true;
    $('view-key').hidden = false;
    $('key-error').textContent = error || '';
    $('key-input').focus();
  }

  function connect(key) {
    if (socket) {
      socket.removeAllListeners();
      socket.close();
    }
    socket = io({ auth: { role: 'host', key } });
    socket.on('connect', () => {
      $('banner').hidden = true;
      $('view-key').hidden = true;
      $('stage').hidden = false;
      $('controls').hidden = false;
    });
    socket.on('connect_error', (err) => {
      if (err && err.message === 'unauthorized') {
        sessionStorage.removeItem(KEY_STORAGE);
        socket.close();
        showKeyPrompt('That host key was not accepted.');
      } else {
        $('banner').hidden = false;
      }
    });
    socket.on('disconnect', () => {
      $('banner').hidden = false;
    });
    socket.on('host:state', (next) => {
      const previousParticipants = state && state.participants;
      const newParticipantJoined =
        previousParticipants && next.participants.some((name) => !previousParticipants.includes(name));
      const newVoteCast =
        state &&
        state.phase === 'question' &&
        next.phase === 'question' &&
        state.type !== 'open' &&
        next.type !== 'open' &&
        state.index === next.index &&
        next.votedNames.some((name) => !state.votedNames.includes(name));
      state = next;
      if (soundOn && newVoteCast) Flair.sleighBells();
      else if (soundOn && newParticipantJoined) Flair.joinChime();
      if (!drumrolling) render();
    });
  }

  function send(event) {
    if (!socket || !socket.connected) return Promise.resolve({ ok: false });
    return new Promise((resolve) => {
      socket.timeout(5000).emit(event, (err, res) => resolve(err ? { ok: false } : res));
    });
  }

  function show(view) {
    for (const v of ['lobby', 'question', 'finished']) $(`view-${v}`).hidden = v !== view;
  }

  // Reuses existing chips so only newly added names animate in.
  function renderChips(list, names, { animate = true } = {}) {
    const existing = new Map([...list.children].map((li) => [li.dataset.name, li]));
    list.replaceChildren(
      ...names.map((name) => {
        const current = existing.get(name);
        if (current) return current;
        const chip = document.createElement('li');
        chip.className = animate ? 'chip pop' : 'chip';
        chip.dataset.name = name;
        chip.textContent = name;
        return chip;
      }),
    );
  }

  function headline(s) {
    const r = s.results;
    if (r.total === 0) return 'No votes? Bah, humbug! 🎅';
    if (r.winner === null) return "It's a tie! The elves are split. 🤝";
    return `The sleigh has spoken: ${s.options[r.winner]}! 🛷`;
  }

  function renderLobby(s, indexChanged) {
    $('join-url').textContent = `${window.location.origin}/`;
    const n = s.participants.length;
    $('joined-count').textContent =
      n === 0 ? 'Waiting for elves to join…' : `${n} ${n === 1 ? 'elf has' : 'elves have'} joined`;
    renderChips($('lobby-names'), s.participants, { animate: !indexChanged });
    show('lobby');
  }

  function renderQuestion(s, indexChanged) {
    const r = s.results;
    $('q-number').textContent = `Question ${s.index + 1} of ${s.total}`;
    QuestionText.render($('q-prompt'), s.prompt);
    const isOpen = s.type === 'open';
    $('open-hint').hidden = !isOpen;
    $('vote-options').hidden = isOpen;
    if (isOpen) {
      $('status').hidden = true;
      $('drumroll').hidden = true;
      $('headline').hidden = true;
      show('question');
      return;
    }

    cards.forEach((card, i) => {
      card.querySelector('.option-label').textContent = s.options[i];
      card.classList.toggle('revealed', Boolean(r));
      card.classList.toggle('winner', Boolean(r) && r.winner === i);
      card.classList.toggle('loser', Boolean(r) && r.winner !== null && r.winner !== i);
      card.querySelector('.fill').style.height = r ? `${r.percents[i]}%` : '0';
      card.querySelector('.pct').textContent = r ? `${r.percents[i]}%` : '';
      card.querySelector('.count').textContent = r ? `${r.counts[i]} ${r.counts[i] === 1 ? 'vote' : 'votes'}` : '';
      const names = card.querySelector('.option-names');
      if (indexChanged) names.replaceChildren();
      renderChips(names, r ? r.names[i] : [], { animate: false });
    });

    const voted = $('voted-names');
    if (indexChanged) voted.replaceChildren();
    $('voted-count').textContent = `${s.votedCount} of ${s.participantCount} voted`;
    renderChips(voted, s.votedNames, { animate: !indexChanged });

    $('status').hidden = Boolean(r) || drumrolling;
    $('drumroll').hidden = !drumrolling;
    $('headline').hidden = !r;
    $('headline').textContent = r ? headline(s) : '';
    show('question');
  }

  function renderControls() {
    const s = state;
    const next = $('btn-next');
    $('btn-prev').disabled = drumrolling || !s || s.index <= -1;
    next.disabled = drumrolling || !s || s.phase === 'finished';
    next.textContent = !s || s.phase === 'lobby' ? 'Start ▶' : s.index >= s.total - 1 ? 'Finish ▶' : 'Next ▶';
    next.classList.toggle('btn-primary', Boolean(s) && s.phase === 'lobby');
    $('btn-reveal').hidden = !s || s.phase !== 'question' || s.type === 'open';
    $('btn-reveal').disabled = drumrolling || !s || Boolean(s.revealed);
    const sound = $('btn-sound');
    sound.textContent = soundOn ? '🔊' : '🔇';
    sound.title = soundOn ? 'Sound effects on (click to mute)' : 'Sound effects off (click to unmute)';
    sound.setAttribute('aria-label', soundOn ? 'Mute sound effects' : 'Unmute sound effects');
    sound.setAttribute('aria-pressed', String(soundOn));
    $('sound-hint').hidden = !soundOn || Flair.isAudioReady();
  }

  function render() {
    renderControls();
    if (!state) return;
    const s = state;
    const stage = $('stage');
    const indexChanged = rendered.index !== s.index;
    const justRevealed = !indexChanged && s.phase === 'question' && s.revealed && !rendered.revealed;
    if (indexChanged) stage.classList.remove('animate-reveal');
    if (justRevealed) stage.classList.add('animate-reveal');
    stage.classList.toggle('drumrolling', drumrolling);

    if (s.phase === 'lobby') renderLobby(s, indexChanged);
    else if (s.phase === 'question') renderQuestion(s, indexChanged);
    else show('finished');

    if (justRevealed && s.results.total > 0) {
      Flair.celebrate();
      if (soundOn) Flair.confettiPop();
    }
    rendered = { index: s.index, revealed: Boolean(s.revealed) };
  }

  function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function goNext() {
    if (drumrolling || !state || state.phase === 'finished') return;
    if (soundOn) Flair.unlockAudio();
    send('host:next');
  }

  function goPrev() {
    if (drumrolling || !state || state.index <= -1) return;
    send('host:prev');
  }

  async function reveal() {
    if (drumrolling || !state || state.phase !== 'question' || state.type === 'open' || state.revealed) return;
    if (soundOn) Flair.unlockAudio();
    drumrolling = true;
    render();
    const res = await send('host:reveal');
    if (res && res.ok) await (soundOn ? Flair.drumroll(DRUMROLL_MS) : wait(DRUMROLL_MS));
    drumrolling = false;
    render();
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
  }

  $('btn-next').addEventListener('click', goNext);
  $('btn-prev').addEventListener('click', goPrev);
  $('btn-reveal').addEventListener('click', reveal);
  $('btn-full').addEventListener('click', toggleFullscreen);
  $('btn-sound').addEventListener('click', () => {
    soundOn = !soundOn;
    localStorage.setItem(SOUND_STORAGE, soundOn ? 'on' : 'off');
    Flair.setSoundEnabled(soundOn);
    if (soundOn) Flair.unlockAudio();
    renderControls();
  });

  // Browsers block audio until the page gets a click or keypress, so unlock on the first one.
  const unlockOnInteraction = () => {
    if (!soundOn) return;
    const ctx = Flair.unlockAudio();
    if (ctx && ctx.state !== 'running') ctx.resume().then(renderControls, () => {});
    renderControls();
  };
  document.addEventListener('pointerdown', unlockOnInteraction, true);
  document.addEventListener('keydown', unlockOnInteraction, true);

  document.addEventListener('keydown', (event) => {
    if (event.target instanceof HTMLInputElement || event.altKey || event.ctrlKey || event.metaKey) return;
    if ($('stage').hidden) return;
    switch (event.key) {
      case 'ArrowRight':
      case 'PageDown':
        goNext();
        break;
      case 'ArrowLeft':
      case 'PageUp':
        goPrev();
        break;
      case 'r':
      case 'R':
        reveal();
        break;
      case 'f':
      case 'F':
        toggleFullscreen();
        break;
      default:
        return;
    }
    event.preventDefault();
  });

  $('key-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const key = $('key-input').value.trim();
    if (!key) return;
    sessionStorage.setItem(KEY_STORAGE, key);
    $('key-input').value = '';
    connect(key);
  });

  renderControls();
  const savedKey = sessionStorage.getItem(KEY_STORAGE);
  if (savedKey) connect(savedKey);
  else showKeyPrompt();
})();

/* Shared holiday flair: twinkling lights, snow, confetti, and a synthesized drumroll. */
window.Flair = (() => {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function lights() {
    for (const strand of document.querySelectorAll('.lights')) {
      const fill = () => {
        const count = Math.max(8, Math.ceil(strand.clientWidth / 46));
        if (strand.childElementCount === count) return;
        const bulbs = [];
        for (let i = 0; i < count; i += 1) {
          const bulb = document.createElement('span');
          bulb.className = 'bulb';
          bulb.style.animationDelay = `${(Math.random() * 2).toFixed(2)}s`;
          bulb.style.animationDuration = `${(1.1 + Math.random() * 1.4).toFixed(2)}s`;
          bulbs.push(bulb);
        }
        strand.replaceChildren(...bulbs);
      };
      fill();
      window.addEventListener('resize', fill);
    }
  }

  function snow() {
    if (reduceMotion) return;
    const canvas = document.createElement('canvas');
    canvas.className = 'snow';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.prepend(canvas);
    const ctx = canvas.getContext('2d');
    let width = 0;
    let height = 0;

    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const makeFlake = (anywhere) => ({
      x: Math.random() * width,
      y: anywhere ? Math.random() * height : -10,
      r: 1 + Math.random() * 3,
      speed: 0.4 + Math.random() * 1.1,
      drift: Math.random() * Math.PI * 2,
      opacity: 0.35 + Math.random() * 0.6,
    });
    const flakes = Array.from({ length: Math.min(160, Math.round((width * height) / 11000)) }, () =>
      makeFlake(true),
    );

    let last = performance.now();
    const tick = (now) => {
      const dt = Math.min(50, now - last) / 16.67;
      last = now;
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = '#ffffff';
      for (const f of flakes) {
        f.y += f.speed * dt;
        f.drift += 0.01 * dt;
        f.x += Math.sin(f.drift) * 0.5 * dt;
        if (f.y > height + 10) Object.assign(f, makeFlake(false));
        if (f.x > width + 5) f.x = -5;
        if (f.x < -5) f.x = width + 5;
        ctx.globalAlpha = f.opacity;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  function celebrate() {
    if (typeof window.confetti !== 'function' || reduceMotion) return;
    const colors = ['#d42d3f', '#f7c948', '#23a35a', '#ffffff'];
    window.confetti({ particleCount: 160, spread: 100, origin: { y: 0.6 }, colors });
    const end = Date.now() + 1500;
    (function frame() {
      window.confetti({ particleCount: 5, angle: 60, spread: 65, origin: { x: 0, y: 0.75 }, colors });
      window.confetti({ particleCount: 5, angle: 120, spread: 65, origin: { x: 1, y: 0.75 }, colors });
      if (Date.now() < end) requestAnimationFrame(frame);
    })();
  }

  let audioCtx = null;
  let audioMaster = null;
  let soundEnabled = true;

  // Must be called from a user gesture (click/keypress) so the browser allows audio.
  function unlockAudio() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    if (!audioCtx) audioCtx = new AudioContextClass();
    if (!audioMaster) {
      audioMaster = audioCtx.createGain();
      audioMaster.gain.value = soundEnabled ? 1 : 0;
      audioMaster.connect(audioCtx.destination);
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }

  function setSoundEnabled(enabled) {
    soundEnabled = enabled;
    if (audioMaster) audioMaster.gain.setTargetAtTime(enabled ? 1 : 0, audioCtx.currentTime, 0.01);
  }

  function noiseBuffer(ctx, seconds) {
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  function confettiPop() {
    const ctx = audioCtx;
    if (!ctx) return;

    const start = ctx.currentTime + 0.01;
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer(ctx, 0.08);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1800;
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.65, start);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, start + 0.07);
    noise.connect(filter).connect(noiseGain).connect(audioMaster);
    noise.start(start);

    const tone = ctx.createOscillator();
    tone.type = 'sine';
    tone.frequency.setValueAtTime(150, start);
    tone.frequency.exponentialRampToValueAtTime(55, start + 0.12);
    const toneGain = ctx.createGain();
    toneGain.gain.setValueAtTime(0.45, start);
    toneGain.gain.exponentialRampToValueAtTime(0.001, start + 0.13);
    tone.connect(toneGain).connect(audioMaster);
    tone.start(start);
    tone.stop(start + 0.14);
  }

  function joinChime() {
    const ctx = audioCtx;
    if (!ctx) return;

    const start = ctx.currentTime + 0.01;
    for (const [i, frequency] of [880, 1174.66, 1568].entries()) {
      const time = start + i * 0.09;
      const tone = ctx.createOscillator();
      tone.type = 'sine';
      tone.frequency.value = frequency;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.exponentialRampToValueAtTime(0.16, time + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.3);
      tone.connect(gain).connect(audioMaster);
      tone.start(time);
      tone.stop(time + 0.31);
    }
  }

  function isAudioReady() {
    return Boolean(audioCtx) && audioCtx.state === 'running';
  }

  // A quick sleigh-bell shake: a few jingles of bright noise plus inharmonic bell partials.
  function sleighBells() {
    const ctx = audioCtx;
    if (!ctx) return;

    const noise = noiseBuffer(ctx, 0.2);
    const start = ctx.currentTime + 0.01;
    [0, 0.07, 0.13, 0.2].forEach((offset, shake) => {
      const time = start + offset;
      const level = shake === 0 ? 0.5 : 0.35;

      const src = ctx.createBufferSource();
      src.buffer = noise;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = 7500;
      band.Q.value = 1.2;
      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(level, time);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, time + 0.12);
      src.connect(band).connect(noiseGain).connect(audioMaster);
      src.start(time, 0, 0.13);

      for (const base of [2650, 3720, 5210]) {
        const bell = ctx.createOscillator();
        bell.type = 'sine';
        bell.frequency.value = base * (0.97 + Math.random() * 0.06);
        const bellGain = ctx.createGain();
        bellGain.gain.setValueAtTime(0.0001, time);
        bellGain.gain.exponentialRampToValueAtTime(level * 0.18, time + 0.004);
        bellGain.gain.exponentialRampToValueAtTime(0.001, time + 0.22);
        bell.connect(bellGain).connect(audioMaster);
        bell.start(time);
        bell.stop(time + 0.23);
      }
    });
  }

  // Snare roll that speeds up and swells, ending in a cymbal crash + kick. Resolves when the roll ends.
  function drumroll(durationMs = 2200) {
    const done = new Promise((resolve) => setTimeout(resolve, durationMs));
    const ctx = unlockAudio();
    if (!ctx) return done;

    const noise = noiseBuffer(ctx, 2);
    const master = ctx.createGain();
    master.gain.value = 0.8;
    master.connect(audioMaster);

    const start = ctx.currentTime + 0.05;
    const duration = durationMs / 1000;

    const hit = (time, volume) => {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = 1800;
      band.Q.value = 0.8;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(volume, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.09);
      src.connect(band).connect(gain).connect(master);
      src.start(time, Math.random() * 1.5, 0.1);

      const body = ctx.createOscillator();
      body.type = 'triangle';
      body.frequency.setValueAtTime(190, time);
      body.frequency.exponentialRampToValueAtTime(120, time + 0.08);
      const bodyGain = ctx.createGain();
      bodyGain.gain.setValueAtTime(volume * 0.5, time);
      bodyGain.gain.exponentialRampToValueAtTime(0.001, time + 0.08);
      body.connect(bodyGain).connect(master);
      body.start(time);
      body.stop(time + 0.1);
    };

    for (let t = 0; t < duration; ) {
      const progress = t / duration;
      hit(start + t, 0.15 + 0.55 * progress);
      t += 0.075 - 0.038 * progress;
    }

    const end = start + duration;
    const crash = ctx.createBufferSource();
    crash.buffer = noise;
    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 5000;
    const crashGain = ctx.createGain();
    crashGain.gain.setValueAtTime(0.8, end);
    crashGain.gain.exponentialRampToValueAtTime(0.001, end + 1.6);
    crash.connect(highpass).connect(crashGain).connect(master);
    crash.start(end, 0, 1.7);

    const kick = ctx.createOscillator();
    kick.frequency.setValueAtTime(150, end);
    kick.frequency.exponentialRampToValueAtTime(40, end + 0.4);
    const kickGain = ctx.createGain();
    kickGain.gain.setValueAtTime(1, end);
    kickGain.gain.exponentialRampToValueAtTime(0.001, end + 0.5);
    kick.connect(kickGain).connect(master);
    kick.start(end);
    kick.stop(end + 0.6);

    return done;
  }

  lights();
  snow();

  return { celebrate, confettiPop, joinChime, sleighBells, isAudioReady, setSoundEnabled, unlockAudio, drumroll };
})();

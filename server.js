'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const express = require('express');
const { Server } = require('socket.io');
const { Game } = require('./src/game');

const PORT = Number(process.env.PORT) || 3000;
const QUESTIONS_FILE = process.env.QUESTIONS_FILE || path.join(__dirname, 'questions.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

const hostKeyFromEnv = (process.env.HOST_KEY || '').trim();
const HOST_KEY = hostKeyFromEnv || crypto.randomBytes(12).toString('hex');

const game = new Game(JSON.parse(fs.readFileSync(QUESTIONS_FILE, 'utf8')));

// Written by deploy.ps1 so the script can tell when the new build is the one serving traffic.
let deployId = null;
try {
  deployId = fs.readFileSync(path.join(__dirname, 'deploy-id.txt'), 'utf8').trim() || null;
} catch {
  // Not deployed by deploy.ps1 (e.g. running locally).
}

function isHostKey(candidate) {
  if (typeof candidate !== 'string') return false;
  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(HOST_KEY).digest();
  return crypto.timingSafeEqual(a, b);
}

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'no-referrer');
  next();
});

// Changes on every process start so restart.ps1 can tell the restarted app from the old one.
const bootId = crypto.randomUUID();
let sessionId = bootId;

app.get('/healthz', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ status: 'ok', phase: game.phase, questions: game.total, deployId, bootId });
});
// Resets the game to an empty lobby without restarting the app. Used by restart.ps1.
app.post('/admin/reset', (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!isHostKey(req.get('x-host-key'))) return res.status(401).json({ ok: false, error: 'unauthorized' });
  resetGame();
  res.json({ ok: true, phase: game.phase });
});
app.get('/host', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(PUBLIC_DIR, 'host.html'));
});
app.get('/vendor/confetti.js', (req, res) => {
  res.sendFile(require.resolve('canvas-confetti/dist/confetti.browser.js'));
});
app.use(express.static(PUBLIC_DIR, { index: 'index.html' }));

const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 10_000 });

io.use((socket, next) => {
  const { role, key } = socket.handshake.auth || {};
  if (role === 'host') {
    if (!isHostKey(key)) return next(new Error('unauthorized'));
    socket.data.isHost = true;
  }
  next();
});

function emitHostState() {
  io.to('host').emit('host:state', game.hostState());
}

function emitParticipantState(id) {
  io.to(`p:${id}`).emit('state', game.participantState(id));
}

function emitAllParticipantStates() {
  for (const socket of io.of('/').sockets.values()) {
    const id = socket.data.participantId;
    if (id) socket.emit('state', game.participantState(id));
  }
}

function emitEverything() {
  emitAllParticipantStates();
  emitHostState();
}

function resetGame() {
  sessionId = crypto.randomUUID();
  game.reset();
  for (const socket of io.of('/').sockets.values()) {
    if (socket.data.isHost) continue;
    const id = socket.data.participantId;
    if (id) socket.leave(`p:${id}`);
    delete socket.data.participantId;
    socket.emit('game:session', sessionId);
  }
  emitHostState();
}

function respond(ack, payload) {
  if (typeof ack === 'function') ack(payload);
}

io.on('connection', (socket) => {
  if (socket.data.isHost) {
    socket.join('host');
    socket.emit('host:state', game.hostState());

    const hostAction = (event, action) => {
      socket.on(event, (ack) => {
        const changed = action();
        if (changed) emitEverything();
        respond(ack, { ok: changed });
      });
    };
    hostAction('host:next', () => game.next());
    hostAction('host:prev', () => game.prev());
    hostAction('host:reveal', () => game.reveal());
    return;
  }

  socket.emit('game:session', sessionId);

  socket.on('join', (payload, ack) => {
    const { id, name } = payload || {};
    const result = game.join(id, name);
    if (!result.ok) return respond(ack, result);

    if (socket.data.participantId !== id) {
      if (socket.data.participantId) {
        socket.leave(`p:${socket.data.participantId}`);
        game.detach(socket.data.participantId);
      }
      socket.data.participantId = id;
      socket.join(`p:${id}`);
      game.attach(id);
    }
    respond(ack, result);
    socket.emit('state', game.participantState(id));
    emitHostState();
  });

  socket.on('vote', (payload, ack) => {
    const id = socket.data.participantId;
    const { questionIndex, option } = payload || {};
    const result = game.vote(id, questionIndex, option);
    respond(ack, result);
    if (id) emitParticipantState(id);
    if (result.ok) emitHostState();
  });

  socket.on('disconnect', () => {
    const id = socket.data.participantId;
    if (!id) return;
    game.detach(id);
    emitHostState();
  });
});

server.listen(PORT, () => {
  const base = `http://localhost:${PORT}`;
  console.log(`Sleigh or Nay is running with ${game.total} questions.`);
  console.log(`  Participants: ${base}/`);
  if (!hostKeyFromEnv) {
    console.log(`  Host:         ${base}/host?key=${HOST_KEY}`);
    console.log('  (HOST_KEY not set, so a random key was generated for this run.)');
  } else {
    console.log(`  Host:         ${base}/host?key=<HOST_KEY>`);
  }
});

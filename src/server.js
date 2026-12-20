const path = require('path');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const { WebSocketServer } = require('ws');
const { Game, other, normTime } = require('./game');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, '..', 'public');
const ROOM_TTL = 1000 * 60 * 60 * 24 * 7; // drop rooms idle for a week
// Games are saved here so they survive restarts and redeploys. On Railway
// this is a mounted volume.
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const SAVE_FILE = path.join(DATA_DIR, 'rooms.json');

const app = express();
app.use(express.static(PUBLIC));
app.use(express.json({ limit: '1kb' }));
app.get('/g/:id', (req, res) => res.sendFile(path.join(PUBLIC, 'index.html')));
app.get('/health', (req, res) => res.send('ok'));

const rooms = new Map();
// When the lobby went live. Older games were never meant to be listed.
const LOBBY_START = 1797747403000;
const newId = (n) => crypto.randomBytes(n).toString('base64url');

// ----- saving -----

function snapshot() {
  const out = [];
  for (const [id, r] of rooms) {
    out.push({ id, time: r.time, hard: r.hard, openSpec: r.openSpec, mode: r.mode, listed: r.listed, created: r.created, seats: r.seats, touched: r.touched, rematch: [...r.rematch], game: r.game.toJSON() });
  }
  return JSON.stringify({ v: 1, savedAt: Date.now(), rooms: out });
}

function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = SAVE_FILE + '.tmp';
    fs.writeFileSync(tmp, snapshot());
    fs.renameSync(tmp, SAVE_FILE);
  } catch (err) {
    console.error('Could not save games:', err.message);
  }
}

let saveTimer = null;
function save() {
  if (!saveTimer) saveTimer = setTimeout(saveNow, 300);
}

function load() {
  let data;
  try {
    data = JSON.parse(fs.readFileSync(SAVE_FILE, 'utf8'));
  } catch {
    return;
  }
  for (const r of data.rooms || []) {
    try {
      const room = makeRoom(r.time, r.hard, r.openSpec, r.mode);
      room.game = Game.fromJSON(r.game);
      room.seats = r.seats;
      room.touched = r.touched;
      // Games from before the lobby existed were never meant to be public.
      room.listed = r.listed === true && r.created >= LOBBY_START;
      room.created = r.created || r.touched;
      room.rematch = new Set(r.rematch);
      rooms.set(r.id, room);
    } catch (err) {
      console.error('Could not load game', r.id, err.message);
    }
  }
  console.log(`Loaded ${rooms.size} saved game(s)`);
}

for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    saveNow();
    process.exit(0);
  });
}

app.post('/api/new', (req, res) => {
  let id;
  do id = newId(4).replace(/[-_]/g, 'x'); while (rooms.has(id));
  // body.time: { base: minutes, inc: seconds }, or null for no clock
  const t = req.body && req.body.time;
  const time = t ? normTime({ base: Number(t.base) * 60000, inc: Number(t.inc) * 1000 }) : null;
  const hard = !!(req.body && req.body.hard === true);
  const openSpec = !!(req.body && req.body.spectators === 'open');
  const mode = req.body && req.body.mode === 'lives' ? 'lives' : 'classic';
  const room = makeRoom(time, hard, openSpec, mode);
  room.listed = !(req.body && req.body.listed === false);
  rooms.set(id, room);
  save();
  res.json({ id });
});

function makeRoom(time, hard = false, openSpec = false, mode = 'classic') {
  return {
    time,
    hard,
    openSpec,
    mode,
    flagTimer: null,
    game: new Game({ time, hard, openSpec, mode }),
    seats: { w: null, b: null }, // { token, name }
    sockets: new Set(),
    touched: Date.now(),
    created: Date.now(),
    listed: true,
    rematch: new Set(),
  };
}

// The lobby: listed games still waiting for a player, being played, or
// finished in the last 15 minutes. Never tokens, hands or cards.
app.get('/api/games', (req, res) => {
  const now = Date.now();
  const games = [];
  for (const [id, r] of rooms) {
    if (!r.listed) continue;
    const g = r.game;
    const over = !!g.result;
    if (over && now - r.touched > 15 * 60000) continue;
    const seated = (r.seats.w ? 1 : 0) + (r.seats.b ? 1 : 0);
    if (seated === 0) continue;
    let watching = 0;
    const online = { w: false, b: false };
    for (const ws of r.sockets) {
      if (ws.color === 'w' || ws.color === 'b') online[ws.color] = true;
      else watching++;
    }
    if (!over && seated === 2 && !online.w && !online.b && now - r.touched > 30 * 60000) continue;
    // An open seat nobody is waiting at any more.
    if (!over && seated < 2 && !online.w && !online.b && now - r.touched > 10 * 60000) continue;
    games.push({
      id,
      status: over ? 'over' : seated < 2 ? 'open' : 'live',
      w: r.seats.w ? { name: r.seats.w.name, online: online.w } : null,
      b: r.seats.b ? { name: r.seats.b.name, online: online.b } : null,
      moves: g.log.length,
      time: r.time,
      hard: r.hard,
      openSpec: r.openSpec,
      mode: r.mode || 'classic',
      watching,
      result: over ? { winner: g.result.winner || null, reason: g.result.reason } : null,
      created: r.created,
      touched: r.touched,
    });
  }
  const rank = { open: 0, live: 1, over: 2 };
  games.sort((a, b) => rank[a.status] - rank[b.status] || b.touched - a.touched);
  res.set('Cache-Control', 'no-store');
  res.json({ games: games.slice(0, 60) });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

function cleanName(s) {
  return String(s || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 24) || null;
}

function send(ws, msg) {
  if (ws.readyState === 1) ws.send(JSON.stringify(msg));
}

// Wake up when the player on the clock would run out, so a flag falls
// even if nobody does anything.
function watchClock(room) {
  clearTimeout(room.flagTimer);
  const g = room.game;
  if (!g.running || g.result) return;
  room.flagTimer = setTimeout(() => {
    if (g === room.game && g.checkFlag()) broadcast(room);
    else watchClock(room);
  }, g.timeLeft(g.running) + 50);
}

function broadcast(room) {
  watchClock(room);
  save();
  const online = { w: false, b: false };
  for (const ws of room.sockets) if (ws.color === 'w' || ws.color === 'b') online[ws.color] = true;
  const players = {
    w: room.seats.w ? { name: room.seats.w.name, online: online.w } : null,
    b: room.seats.b ? { name: room.seats.b.name, online: online.b } : null,
  };
  for (const ws of room.sockets) {
    send(ws, {
      t: 'state',
      state: room.game.view(ws.color),
      players,
      rematch: [...room.rematch],
    });
  }
}

wss.on('connection', (ws) => {
  ws.alive = true;
  ws.on('pong', () => (ws.alive = true));

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (msg.t === 'join') return join(ws, msg);
    const room = ws.room;
    if (!room) return;
    room.touched = Date.now();
    const g = room.game;
    const c = ws.color;
    if (c !== 'w' && c !== 'b') return;
    try {
      switch (msg.t) {
        case 'play':
          g.play(c, Number(msg.cardId), String(msg.from), String(msg.to), msg.promotion ? String(msg.promotion) : null);
          break;
        case 'accept':
          g.accept(c);
          break;
        case 'doubt':
          g.doubt(c);
          break;
        case 'reveal':
          g.reveal(c);
          break;
        case 'double':
          g.double(c);
          break;
        case 'call':
          g.call(c);
          break;
        case 'backoff':
          g.backOff(c);
          break;
        case 'allin':
          g.allIn(c);
          break;
        case 'fold':
          g.fold(c);
          break;
        case 'giveup':
          g.giveUp(c, Number(msg.cardId));
          break;
        case 'take':
          g.takePiece(c, String(msg.square || ''));
          break;
        case 'resign':
          g.resign(c);
          break;
        case 'draw':
          g.offerDraw(c);
          break;
        case 'drawAnswer':
          g.answerDraw(c, !!msg.yes);
          break;
        case 'rematch':
          if (!g.result) return;
          room.rematch.add(c);
          if (room.rematch.size === 2) {
            // New game, colours swapped.
            room.game = new Game({ time: room.time, hard: room.hard, openSpec: room.openSpec, mode: room.mode });
            room.seats = { w: room.seats.b, b: room.seats.w };
            room.rematch.clear();
            for (const s of room.sockets) if (s.color === 'w' || s.color === 'b') s.color = other(s.color);
            for (const s of room.sockets) send(s, { t: 'seat', color: s.color });
          }
          break;
        default:
          return;
      }
    } catch (e) {
      return send(ws, { t: 'error', message: e.message });
    }
    broadcast(room);
  });

  ws.on('close', () => {
    if (ws.room) {
      ws.room.sockets.delete(ws);
      broadcast(ws.room);
    }
  });
});

function join(ws, msg) {
  const room = rooms.get(String(msg.room));
  if (!room) return send(ws, { t: 'error', message: 'No game with that link. Start a new one.', fatal: true });
  if (ws.room) ws.room.sockets.delete(ws);
  ws.room = room;
  room.touched = Date.now();
  const name = cleanName(msg.name);
  let color = null;
  for (const c of ['w', 'b']) if (room.seats[c] && msg.token && room.seats[c].token === msg.token) color = c;
  let token = msg.token;
  if (!color) {
    const free = ['w', 'b'].filter((c) => !room.seats[c]);
    if (free.length) {
      color = free[Math.floor(Math.random() * free.length)];
      token = newId(16);
      room.seats[color] = { token, name };
    }
  }
  if (color && name) room.seats[color].name = name;
  ws.color = color || 'spectator';
  room.sockets.add(ws);
  send(ws, { t: 'joined', color: ws.color, token: color ? token : null });
  broadcast(room);
}

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) {
      ws.terminate();
      continue;
    }
    ws.alive = false;
    ws.ping();
  }
  const now = Date.now();
  for (const [id, room] of rooms) {
    if (!room.sockets.size && now - room.touched > ROOM_TTL) {
      rooms.delete(id);
      save();
    }
  }
}, 30000);

load();
for (const room of rooms.values()) watchClock(room);

server.listen(PORT, () => console.log(`Chess Deck listening on :${PORT}`));

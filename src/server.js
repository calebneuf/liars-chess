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

// ----- limits, so a flood of junk games or messages can't take the server down -----
const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
const LIMITS = {
  rooms: num(process.env.MAX_ROOMS, 300), // games kept at once
  saveBytes: num(process.env.MAX_SAVE_MB, 5) * 1024 * 1024, // size of the save file
  newPerIp: num(process.env.MAX_NEW_PER_IP, 10), // games one address can make...
  newWindow: 10 * 60000, // ...per 10 minutes
  socketsPerIp: num(process.env.MAX_SOCKETS_PER_IP, 12),
  sockets: num(process.env.MAX_SOCKETS, 600),
  msgBurst: 40, // messages one connection may send in a burst...
  msgPerSec: 4, // ...refilling at this rate
  msgBytes: 2048,
};
// Behind Cloudflare the visitor's address is in CF-Connecting-IP. Only trust
// it when told to (TRUST_CF=1), since anyone can send that header otherwise.
const TRUST_CF = process.env.TRUST_CF === '1';
function clientIp(req) {
  const cf = TRUST_CF && req.headers['cf-connecting-ip'];
  return String(cf || req.socket.remoteAddress || 'unknown');
}
const made = new Map(); // ip -> [times a game was made]
function allowNewGame(ip) {
  const now = Date.now();
  const list = (made.get(ip) || []).filter((t) => now - t < LIMITS.newWindow);
  if (list.length >= LIMITS.newPerIp) return false;
  list.push(now);
  made.set(ip, list);
  return true;
}
const socketsByIp = new Map(); // ip -> open connections

const app = express();
app.disable('x-powered-by');
// Pages, scripts and styles change with each deploy, so browsers and
// Cloudflare must check back (cheap, thanks to ETags). Pieces, sounds and the
// icon rarely change and may be kept for a day.
// The page links its scripts and styles with ?v=<boot time>, so a browser
// holding old copies fetches the new ones after every deploy.
const BUILD = Date.now().toString(36);
const PAGE = fs
  .readFileSync(path.join(PUBLIC, 'index.html'), 'utf8')
  .replace(/(href|src)="\/([\w-]+\.(?:css|js))"/g, `$1="/$2?v=${BUILD}"`);
const sendPage = (req, res) => res.set('Cache-Control', 'no-cache').type('html').send(PAGE);
app.get(['/', '/index.html', '/g/:id'], sendPage);
app.use(
  express.static(PUBLIC, {
    index: false,
    setHeaders(res, file) {
      // Versioned by ?v= from the page, so they can be kept; still revalidate.
      res.set('Cache-Control', /\.(html|js|css)$/.test(file) ? 'no-cache' : 'public, max-age=86400');
    },
  })
);
app.use(express.json({ limit: '1kb' }));
app.get('/health', (req, res) => res.send('ok'));

// Ads (Google AdSense), off unless a publisher id is set. They only show on
// the home page, never during a game.
//   ADSENSE_CLIENT  ca-pub-1234567890123456
//   ADSENSE_SLOT_SIDE / ADSENSE_SLOT_INLINE  ad unit ids from AdSense (optional)
const ADS = /^ca-pub-\d{10,20}$/.test(process.env.ADSENSE_CLIENT || '')
  ? { client: process.env.ADSENSE_CLIENT, side: process.env.ADSENSE_SLOT_SIDE || null, inline: process.env.ADSENSE_SLOT_INLINE || null }
  : null;
app.get('/api/config', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ ads: ADS });
});
// AdSense checks this file to confirm the site may show its ads.
app.get('/ads.txt', (req, res) => {
  res.type('text/plain');
  res.send(ADS ? `google.com, ${ADS.client.replace('ca-', '')}, DIRECT, f08c47fec0942fa0\n` : '');
});

const rooms = new Map();
// When the lobby went live. Older games were never meant to be listed.
const LOBBY_START = 1797747403000;
const newId = (n) => crypto.randomBytes(n).toString('base64url');

// ----- saving -----

function snapshot(skip = new Set()) {
  const out = [];
  for (const [id, r] of rooms) {
    if (skip.has(id)) continue;
    out.push({ id, time: r.time, hard: r.hard, openSpec: r.openSpec, listed: r.listed, created: r.created, seats: r.seats, touched: r.touched, rematch: [...r.rematch], game: r.game.toJSON() });
  }
  return JSON.stringify({ v: 1, savedAt: Date.now(), rooms: out });
}

// Rooms nobody is connected to, oldest first: the ones to drop when full.
function idleRooms() {
  return [...rooms].filter(([, r]) => !r.sockets.size).sort((a, b) => a[1].touched - b[1].touched);
}

function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    let data = snapshot();
    // Keep the save file small: leave the oldest idle games out of it. They
    // stay in memory until the next restart, so players can still join them.
    if (data.length > LIMITS.saveBytes) {
      const skip = new Set();
      for (const [id] of idleRooms()) {
        skip.add(id);
        data = snapshot(skip);
        if (data.length <= LIMITS.saveBytes) break;
      }
      console.log(`Save over ${LIMITS.saveBytes} bytes: left ${skip.size} idle game(s) out of the file`);
    }
    const tmp = SAVE_FILE + '.tmp';
    fs.writeFileSync(tmp, data);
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
    // Games saved by the old card-penalty engine (save version 1) are not carried over.
    if (!r.game || r.game.v !== 2) continue;
    try {
      const room = makeRoom(r.time, r.hard, r.openSpec);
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
  if (!allowNewGame(clientIp(req))) return res.status(429).json({ error: 'Too many new games. Wait a few minutes.' });
  if (rooms.size >= LIMITS.rooms) {
    // Make room by dropping the oldest game nobody is in.
    // Never drop a game made in the last 30 minutes: its players may not have
    // opened the link yet.
    const idle = idleRooms().filter(([, r]) => Date.now() - r.created > 30 * 60000);
    if (!idle.length) return res.status(503).json({ error: 'The server is full right now. Try again soon.' });
    rooms.delete(idle[0][0]);
  }
  let id;
  do id = newId(4).replace(/[-_]/g, 'x'); while (rooms.has(id));
  // body.time: { base: minutes, inc: seconds }, or null for no clock
  const t = req.body && req.body.time;
  const time = t ? normTime({ base: Number(t.base) * 60000, inc: Number(t.inc) * 1000 }) : null;
  const hard = !!(req.body && req.body.hard === true);
  const openSpec = !!(req.body && req.body.spectators === 'open');
  const room = makeRoom(time, hard, openSpec);
  room.listed = !(req.body && req.body.listed === false);
  rooms.set(id, room);
  save();
  res.json({ id });
});

function makeRoom(time, hard = false, openSpec = false) {
  return {
    time,
    hard,
    openSpec,
    mode: 'lives',
    flagTimer: null,
    game: new Game({ time, hard, openSpec }),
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
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: LIMITS.msgBytes });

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

wss.on('connection', (ws, req) => {
  const ip = clientIp(req);
  const mine = socketsByIp.get(ip) || 0;
  if (mine >= LIMITS.socketsPerIp || wss.clients.size > LIMITS.sockets) {
    ws.close(1013, 'Too many connections');
    return;
  }
  socketsByIp.set(ip, mine + 1);
  ws.alive = true;
  ws.on('pong', () => (ws.alive = true));
  // Token bucket: a burst of messages is fine, a steady flood is cut off.
  let tokens = LIMITS.msgBurst;
  let last = Date.now();

  ws.on('message', (raw) => {
    const now = Date.now();
    tokens = Math.min(LIMITS.msgBurst, tokens + ((now - last) / 1000) * LIMITS.msgPerSec);
    last = now;
    if (--tokens < 0) {
      ws.close(1008, 'Too many messages');
      return;
    }
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    // Only objects are messages: "null" or "5" parse fine but have no .t.
    if (!msg || typeof msg !== 'object') return send(ws, { t: 'error', message: 'Bad message.' });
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
        case 'giveup':
          g.giveUp(c, Number(msg.cardId));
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
            room.game = new Game({ time: room.time, hard: room.hard, openSpec: room.openSpec });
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
    const n = (socketsByIp.get(ip) || 1) - 1;
    if (n > 0) socketsByIp.set(ip, n);
    else socketsByIp.delete(ip);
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
  for (const [ip, list] of made) if (!list.some((t) => now - t < LIMITS.newWindow)) made.delete(ip);
  for (const [id, room] of rooms) {
    if (!room.sockets.size && now - room.touched > ROOM_TTL) {
      rooms.delete(id);
      save();
    }
  }
}, 30000);

load();
for (const room of rooms.values()) watchClock(room);

server.listen(PORT, () => console.log(`Liar's Chess listening on :${PORT}`, TRUST_CF ? '(behind Cloudflare)' : ''));

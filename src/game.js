// Order Cards: chess where every move is backed by a face-down card.
// The server holds the whole game, including both hands, so neither
// player's browser ever learns the other player's cards.
const { Chess } = require('chess.js');

const TYPES = ['p', 'n', 'b', 'r', 'q', 'k'];
const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const HAND = 5;
const WHITE_START = 4; // White moves first, so White starts one card short.
const LIAR_DISCARD = 2;
const WRONG_DOUBT_DISCARD = 1;

let nextCardId = 0;
const other = (c) => (c === 'w' ? 'b' : 'w');

// A time control is { base: ms per player, inc: ms added after each move },
// or null for no clock. Anything outside sane bounds means no clock.
function normTime(tc) {
  if (!tc) return null;
  const base = Math.round(Number(tc.base));
  const inc = Math.round(Number(tc.inc) || 0);
  if (!(base >= 15000 && base <= 3 * 3600000) || !(inc >= 0 && inc <= 60000)) return null;
  return { base, inc };
}

class Game {
  constructor(opts = {}) {
    this.now = opts.now || Date.now;
    this.tc = normTime(opts.time);
    // Clocks: remaining ms per side. Nobody's clock runs until White has
    // played a first move; after that the side to move is always on the clock,
    // including while deciding whether to doubt.
    this.clock = this.tc ? { w: this.tc.base, b: this.tc.base } : null;
    this.running = null;
    this.since = 0;
    this.started = false;
    this.chess = new Chess();
    this.hands = { w: [], b: [] };
    this.pending = null; // the last move, waiting for the opponent to accept or doubt
    this.log = [];
    this.rep = new Map();
    this.result = null;
    this.drawOffer = null;
    this.lastMove = null;
    this.event = null;
    this.seq = 0;
    this.countPosition();
    this.fill('w', WHITE_START);
    this.fill('b', HAND);
  }

  // ----- cards -----

  pieceCounts(color) {
    const c = { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 };
    for (const row of this.chess.board()) for (const sq of row) if (sq && sq.color === color) c[sq.type]++;
    return c;
  }

  // The deck matches the army you still have: each card type is drawn in
  // proportion to how many of that piece you have on the board.
  drawCard(color) {
    const c = this.pieceCounts(color);
    const total = TYPES.reduce((s, t) => s + c[t], 0);
    let r = Math.random() * total;
    for (const t of TYPES) {
      r -= c[t];
      if (r < 0) return { id: ++nextCardId, type: t };
    }
    return { id: ++nextCardId, type: 'k' };
  }

  fill(color, size = HAND) {
    const drawn = [];
    while (this.hands[color].length < size) {
      const card = this.drawCard(color);
      this.hands[color].push(card);
      drawn.push(card.id);
    }
    return drawn;
  }

  discardRandom(color, n) {
    const out = [];
    for (let i = 0; i < n && this.hands[color].length; i++) {
      const j = Math.floor(Math.random() * this.hands[color].length);
      out.push(this.hands[color].splice(j, 1)[0]);
    }
    return out;
  }

  // ----- positions and endings -----

  positionKey() {
    return this.chess.fen().split(' ').slice(0, 4).join(' ');
  }

  countPosition() {
    const k = this.positionKey();
    const n = (this.rep.get(k) || 0) + 1;
    this.rep.set(k, n);
    return n;
  }

  checkEnd(repCount) {
    const ch = this.chess;
    if (ch.isCheckmate()) {
      this.result = { winner: other(ch.turn()), reason: 'Checkmate' };
    } else if (ch.isStalemate()) {
      this.result = { winner: null, reason: 'Stalemate' };
    } else if (ch.isInsufficientMaterial()) {
      this.result = { winner: null, reason: 'Insufficient material' };
    } else if (Number(ch.fen().split(' ')[4]) >= 100) {
      this.result = { winner: null, reason: '50-move rule' };
    } else if (repCount >= 3) {
      this.result = { winner: null, reason: 'Threefold repetition' };
    }
  }

  bump(event) {
    this.seq++;
    this.event = { ...event, seq: this.seq };
    this.syncClock();
  }

  // ----- clocks -----

  // Charge the time since the last check to whoever is on the clock.
  spend() {
    const t = this.now();
    if (this.clock && this.running) this.clock[this.running] -= t - this.since;
    this.since = t;
  }

  // After anything changes: the side to move is on the clock, unless the
  // game has not started or is over.
  syncClock() {
    if (!this.clock) return;
    this.spend();
    this.running = this.result || !this.started ? null : this.chess.turn();
  }

  timeLeft(color) {
    if (!this.clock) return null;
    let ms = this.clock[color];
    if (this.running === color) ms -= this.now() - this.since;
    return Math.max(0, ms);
  }

  // A player whose clock hit zero loses, unless the other side cannot
  // possibly mate (bare king, or king and one knight or bishop): then it is a draw.
  checkFlag() {
    if (!this.clock || !this.running || this.result) return false;
    const c = this.running;
    if (this.timeLeft(c) > 0) return false;
    this.spend();
    this.clock[c] = 0;
    const opp = this.pieceCounts(other(c));
    const extra = opp.p + opp.n + opp.b + opp.r + opp.q;
    const cannotMate = extra === 0 || (extra === 1 && (opp.n === 1 || opp.b === 1));
    this.result = cannotMate
      ? { winner: null, reason: 'Time out vs insufficient material' }
      : { winner: other(c), reason: 'Time out' };
    if (this.pending) this.pending.entry.status = 'accepted';
    this.pending = null;
    this.bump({ type: 'end' });
    return true;
  }

  // ----- actions -----

  play(color, cardId, from, to, promotion) {
    if (this.checkFlag()) return;
    if (this.result) throw new Error('The game is over.');
    if (this.chess.turn() !== color) throw new Error('Not your turn.');
    if (this.pending && this.pending.by === color) throw new Error('Wait for your opponent.');
    const idx = this.hands[color].findIndex((c) => c.id === cardId);
    if (idx < 0) throw new Error('Pick a card from your hand first.');

    // Moving is how you accept your opponent's last move.
    if (this.pending) {
      this.resolveAccept();
      if (this.result) return this.bump({ type: 'accept', by: color });
    }

    const wasInCheck = this.chess.inCheck();
    let move;
    try {
      move = this.chess.move({ from, to, promotion: promotion || 'q' });
    } catch {
      throw new Error('Illegal move.');
    }
    const [card] = this.hands[color].splice(idx, 1);
    const drew = this.fill(color);
    const entry = {
      color,
      san: move.san,
      piece: move.piece,
      card: card.type,
      status: 'pending',
    };
    this.log.push(entry);
    this.pending = { by: color, card, move, wasInCheck, entry };
    this.lastMove = { from: move.from, to: move.to };
    this.drawOffer = null;
    if (this.clock) {
      this.spend();
      if (this.started) this.clock[color] += this.tc.inc;
      this.started = true;
    }
    this.bump({ type: 'play', by: color, cardId: card.id, drew, move: { from: move.from, to: move.to } });
  }

  resolveAccept() {
    const p = this.pending;
    p.entry.status = 'accepted';
    this.pending = null;
    this.checkEnd(this.countPosition());
  }

  accept(color) {
    if (this.checkFlag()) return;
    if (this.result) throw new Error('The game is over.');
    if (!this.pending || this.pending.by === color) throw new Error('Nothing to accept.');
    this.resolveAccept();
    this.bump({ type: 'accept', by: color });
  }

  doubt(color) {
    if (this.checkFlag()) return;
    if (this.result) throw new Error('The game is over.');
    const p = this.pending;
    if (!p || p.by === color) throw new Error('Nothing to doubt.');
    const liar = p.by;
    const honest = p.card.type === p.move.piece;
    this.pending = null;

    if (honest) {
      p.entry.status = 'honest';
      const lost = this.discardRandom(color, WRONG_DOUBT_DISCARD);
      this.bump({ type: 'doubt', by: color, honest: true, card: p.card, lost: lost.map((c) => c.id) });
      this.checkEnd(this.countPosition());
      return;
    }

    p.entry.status = 'caught';
    if (p.wasInCheck) {
      // Bluffing your way out of check: caught means the king falls.
      this.result = { winner: color, reason: 'Bluffed out of check and got caught' };
      this.bump({ type: 'doubt', by: color, honest: false, card: p.card, move: { from: p.move.from, to: p.move.to } });
      return;
    }

    // Undo the move. The liar loses the turn: the position goes back,
    // but it is now the doubter's move.
    const f = p.move.before.split(' ');
    f[1] = color;
    f[3] = '-';
    f[4] = String(Number(f[4]) + 1);
    if (color === 'w') f[5] = String(Number(f[5]) + 1);
    this.chess.load(f.join(' '));
    this.lastMove = null;
    const lost = this.discardRandom(liar, LIAR_DISCARD);
    this.bump({ type: 'doubt', by: color, honest: false, card: p.card, lost: lost.map((c) => c.id), move: { from: p.move.from, to: p.move.to } });
    this.checkEnd(this.countPosition());
  }

  resign(color) {
    if (this.result) return;
    this.result = { winner: other(color), reason: 'Resignation' };
    this.bump({ type: 'end' });
  }

  offerDraw(color) {
    if (this.result) return;
    this.drawOffer = color;
    this.bump({ type: 'drawOffer', by: color });
  }

  answerDraw(color, yes) {
    if (this.result || !this.drawOffer || this.drawOffer === color) return;
    this.drawOffer = null;
    if (yes) this.result = { winner: null, reason: 'Draw agreed' };
    this.bump({ type: yes ? 'end' : 'drawDeclined' });
  }

  // ----- what each seat may see -----

  view(color) {
    const ch = this.chess;
    const turn = ch.turn();
    const mine = color === 'w' || color === 'b';
    const canAct = mine && !this.result && turn === color;
    const legal = canAct
      ? ch.moves({ verbose: true }).map((m) => ({ from: m.from, to: m.to, piece: m.piece, promotion: m.promotion || null }))
      : [];
    const p = this.pending;
    let king = null;
    if (ch.inCheck()) {
      for (const row of ch.board()) for (const sq of row) if (sq && sq.type === 'k' && sq.color === turn) king = sq.square;
    }
    return {
      seq: this.seq,
      you: mine ? color : null,
      fen: ch.fen(),
      turn,
      check: king,
      hand: mine ? this.hands[color] : [],
      handCounts: { w: this.hands.w.length, b: this.hands.b.length },
      pending: p
        ? {
            by: p.by,
            cardId: p.card.id,
            card: p.by === color ? p.card.type : null,
            move: { from: p.move.from, to: p.move.to, san: p.move.san, piece: p.move.piece },
          }
        : null,
      legal,
      lastMove: this.lastMove,
      log: this.log.map((e) => ({
        color: e.color,
        san: e.san,
        piece: e.piece,
        status: e.status,
        // A card is shown once it was flipped, or to the player who played it.
        card: e.status === 'honest' || e.status === 'caught' || e.color === color || this.result ? e.card : null,
      })),
      result: this.result,
      drawOffer: this.drawOffer,
      clock: this.clock
        ? { w: this.timeLeft('w'), b: this.timeLeft('b'), running: this.running, base: this.tc.base, inc: this.tc.inc }
        : null,
      event: this.event,
    };
  }
}

module.exports = { Game, NAMES, other, normTime };

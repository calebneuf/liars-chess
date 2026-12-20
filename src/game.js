// Chess Deck: chess where every move is backed by a face-down card.
// The server holds the whole game, including both hands and decks, so
// neither player's browser ever learns the other player's cards.
const { Chess } = require('chess.js');

const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king', w: 'wild' };
// Each player's deck matches a starting army, plus wild cards that count
// as any piece. At each reshuffle the deck follows the army: cards of
// captured pieces leave it, and a promotion turns a pawn card into the new
// piece's card. Kings and wilds always stay.
const DECK = { p: 8, n: 2, b: 2, r: 2, q: 1, k: 2, w: 2 };
const PIECES = ['p', 'n', 'b', 'r', 'q', 'k'];
const HAND = 5;
const WHITE_START = 4; // White moves first, so White starts one card short.
const LIAR_LOSES = 2; // caught bluffing
const DOUBTER_LOSES = 1; // doubted an honest card
const BACK_OFF_LOSES = 1; // backed off after a double
const FOLD_LOSES = 2; // folded against an all in
const ALLIN_NO_PIECE_LOSES = 4; // all in lost and nothing it can take: cards instead
// Piece values. An all in can take a piece worth no more than the piece
// that moved: a pawn claim risks pawns, a knight claim up to a minor piece,
// a queen or king claim anything.
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 99 };
const DOUBTS_MAX = 3; // doubts in reserve
const DOUBT_RECHARGE = 5; // your own moves to win back one doubt
const ALLIN_RECHARGE = 10; // your own moves before you can go all in again
// Lives mode: your hand size is your life total. A doubt flips the card at
// once; whoever was wrong gives up a card of their choice, face-up, for good.
// No double, no all in, no doubt limit. At 0 lives you lose.
const LIVES = 6;

let nextCardId = 0;
const other = (c) => (c === 'w' ? 'b' : 'w');
const isHonest = (cardType, piece) => cardType === piece || cardType === 'w';

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function newDeck() {
  const cards = [];
  for (const [type, n] of Object.entries(DECK)) for (let i = 0; i < n; i++) cards.push({ id: ++nextCardId, type });
  return { draw: shuffle(cards), discard: [], cycle: 1, limits: { ...DECK } };
}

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
    // Hard mode: no claim ledger. Players keep count in their heads.
    this.hard = !!opts.hard;
    // Open spectators see every card live: both hands, the card on the
    // table and every claim. Players never get this.
    this.openSpec = !!opts.openSpec;
    this.mode = opts.mode === 'lives' ? 'lives' : 'classic';
    this.lives = { w: LIVES, b: LIVES };
    // Cards given up in lives mode, face-up for everyone: { w: [type], b: [type] }
    this.lost = { w: [], b: [] };
    // Lives mode: someone was wrong and must pick a card to give up. { by, entry }
    this.losing = null;
    // Clocks: remaining ms per side. Nobody's clock runs until White has
    // played a first move; after that whoever must act is on the clock.
    this.clock = this.tc ? { w: this.tc.base, b: this.tc.base } : null;
    this.running = null;
    this.since = 0;
    this.started = false;
    this.chess = new Chess();
    this.decks = { w: newDeck(), b: newDeck() };
    // Doubts in reserve, and moves made toward winning one back.
    this.doubts = { w: DOUBTS_MAX, b: DOUBTS_MAX };
    this.doubtCharge = { w: 0, b: 0 };
    // Cards each side has played, and when each last went all in.
    this.moves = { w: 0, b: 0 };
    this.allInAt = { w: -ALLIN_RECHARGE, b: -ALLIN_RECHARGE };
    this.hands = { w: [], b: [] };
    // The last move, waiting on the opponent. stage:
    //   open       the opponent may accept (or reply) or doubt
    //   challenged doubted: the mover may flip the card or double
    //   doubled    the doubter may call (flip at double stakes) or back off
    //   allin      the doubter may call (loser gives up a piece) or fold
    this.pending = null;
    // After a called all in: the winner picks one of the loser's pieces.
    // { by, from, squares }
    this.picking = null;
    this.log = [];
    // Every position the board went through, for the after-game review:
    // { kind: start|move|undo|take, fen, ... }. Moves point at their log entry.
    this.frames = [{ kind: 'start', fen: this.chess.fen() }];
    this.rep = new Map();
    this.result = null;
    this.drawOffer = null;
    this.lastMove = null;
    this.event = null;
    this.seq = 0;
    this.countPosition();
    this.fill('w', this.handSize('w') - 1);
    this.fill('b', this.handSize('b'));
    this.frames[0].hands = this.handTypes();
  }

  get livesMode() {
    return this.mode === 'lives';
  }

  // How many cards you draw back up to.
  handSize(color) {
    return this.livesMode ? this.lives[color] : HAND;
  }

  // Both hands as card types, for the review.
  handTypes() {
    return { w: this.hands.w.map((c) => c.type), b: this.hands.b.map((c) => c.type) };
  }

  // ----- cards -----

  pieceCounts(color) {
    const c = { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 };
    for (const row of this.chess.board()) for (const sq of row) if (sq && sq.color === color) c[sq.type]++;
    return c;
  }

  // When the draw pile runs out, the discard pile is shuffled into a new
  // draw pile. Cards stay face-down: a bluff that got away stays secret.
  reshuffle(color) {
    const d = this.decks[color];
    const result = { color, cycle: d.cycle };
    const cards = d.discard.map((x) => x.card);
    // Fit the deck to the army on the board. Only cards in the pile being
    // shuffled can go; one still in hand waits for a later reshuffle.
    const live = this.pieceCounts(color);
    const owned = { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0, w: 0 };
    for (const c of [...cards, ...this.hands[color]]) owned[c.type]++;
    // A card given up in lives mode is gone, but it stood for a piece: count
    // it so the deck is not refilled to make up for it.
    for (const t of this.lost[color]) owned[t]++;
    // The card just played is on the table: it still belongs to the deck.
    const table = this.pending && this.pending.by === color ? this.pending.card : null;
    if (table) owned[table.type]++;
    const removed = [];
    const added = [];
    for (const t of ['p', 'n', 'b', 'r', 'q']) {
      let extra = owned[t] - live[t];
      for (let i = cards.length - 1; i >= 0 && extra > 0; i--) {
        if (cards[i].type !== t) continue;
        removed.push(t);
        cards.splice(i, 1);
        owned[t]--;
        extra--;
      }
    }
    // Promoted pieces get a card, taken from a leftover pawn card first.
    for (const t of ['n', 'b', 'r', 'q']) {
      while (owned[t] < live[t]) {
        cards.push({ id: ++nextCardId, type: t });
        owned[t]++;
        added.push(t);
      }
    }
    // What can honestly be claimed this cycle: the cards in hand and in the
    // new draw pile. The card on the table was played last cycle.
    d.limits = { ...owned };
    if (table) d.limits[table.type]--;
    for (const t of this.lost[color]) d.limits[t]--;
    result.removed = removed;
    result.added = added;
    d.draw = shuffle(cards);
    d.discard = [];
    d.cycle++;
    return result;
  }

  fill(color, size = this.handSize(color)) {
    const drew = [];
    let reshuffled = null;
    const d = this.decks[color];
    while (this.hands[color].length < size) {
      if (!d.draw.length) {
        if (!d.discard.length) break;
        reshuffled = this.reshuffle(color);
      }
      const card = d.draw.pop();
      this.hands[color].push(card);
      drew.push(card.id);
    }
    return { drew, reshuffled };
  }

  // Penalties take random cards from a hand, but never the last one.
  loseCards(color, n) {
    const hand = this.hands[color];
    const out = [];
    for (let i = 0; i < n && hand.length > 1; i++) {
      const j = Math.floor(Math.random() * hand.length);
      const [card] = hand.splice(j, 1);
      out.push(card);
      this.decks[color].discard.push({ card, entry: null });
    }
    return out;
  }

  // The played card leaves the table for its owner's discard pile.
  discardPlayed(p) {
    this.decks[p.by].discard.push({ card: p.card, entry: p.entry });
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

  // Who has to do something right now.
  actor() {
    const p = this.pending;
    if (p && p.stage === 'challenged') return p.by;
    if (p && (p.stage === 'doubled' || p.stage === 'allin')) return other(p.by);
    if (this.picking) return this.picking.by;
    if (this.losing) return this.losing.by;
    return this.chess.turn();
  }

  // Bluff decisions (flip, double, all in, call, fold, picking a piece)
  // are off the clock. Only real moves and the doubt itself cost time.
  deciding() {
    return !!this.picking || !!this.losing || (!!this.pending && this.pending.stage !== 'open');
  }

  // ----- clocks -----

  spend() {
    const t = this.now();
    if (this.clock && this.running) this.clock[this.running] -= t - this.since;
    this.since = t;
  }

  syncClock() {
    if (!this.clock) return;
    this.spend();
    this.running = this.result || !this.started || this.deciding() ? null : this.actor();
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
    this.picking = null;
    this.losing = null;
    this.bump({ type: 'end' });
    return true;
  }

  guard(color) {
    if (this.checkFlag()) return false;
    if (this.result) throw new Error('The game is over.');
    if (color !== 'w' && color !== 'b') throw new Error('You are watching.');
    return true;
  }

  // ----- actions -----

  play(color, cardId, from, to, promotion) {
    if (!this.guard(color)) return;
    if (this.chess.turn() !== color) throw new Error('Not your turn.');
    if (this.pending && this.pending.by === color) throw new Error('Wait for your opponent.');
    if (this.pending && this.pending.stage !== 'open') throw new Error('Settle the doubt first.');
    if (this.picking) throw new Error('Waiting for a piece to be taken.');
    if (this.losing) throw new Error('Waiting for a card to be given up.');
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
    // The review shows the hand the mover chose from, and which card went.
    const heldBefore = this.handTypes();
    const [card] = this.hands[color].splice(idx, 1);
    const entry = {
      color,
      san: move.san,
      piece: move.piece,
      card: card.type,
      cycle: this.decks[color].cycle,
      status: 'pending',
      revealed: false,
      audited: false,
    };
    this.log.push(entry);
    this.frames.push({ kind: 'move', fen: this.chess.fen(), from: move.from, to: move.to, entry: this.log.length - 1, hands: heldBefore, played: idx });
    this.moves[color]++;
    if (!this.livesMode && this.doubts[color] < DOUBTS_MAX && ++this.doubtCharge[color] >= DOUBT_RECHARGE) {
      this.doubts[color]++;
      this.doubtCharge[color] = 0;
    }
    if (this.doubts[color] >= DOUBTS_MAX) this.doubtCharge[color] = 0;
    this.pending = { by: color, card, move, wasInCheck, entry, stage: 'open' };
    const { drew, reshuffled } = this.fill(color);
    this.lastMove = { from: move.from, to: move.to };
    this.drawOffer = null;
    if (this.clock) {
      this.spend();
      if (this.started) this.clock[color] += this.tc.inc;
      this.started = true;
    }
    this.bump({ type: 'play', by: color, cardId: card.id, drew, reshuffled, move: { from: move.from, to: move.to } });
  }

  resolveAccept() {
    const p = this.pending;
    p.entry.status = 'accepted';
    this.discardPlayed(p);
    this.pending = null;
    this.checkEnd(this.countPosition());
  }

  accept(color) {
    if (!this.guard(color)) return;
    const p = this.pending;
    if (!p || p.by === color || p.stage !== 'open') throw new Error('Nothing to accept.');
    this.resolveAccept();
    this.bump({ type: 'accept', by: color });
  }

  // Doubting does not flip the card yet: the mover may flip it or double.
  doubt(color) {
    if (!this.guard(color)) return;
    const p = this.pending;
    if (!p || p.by === color || p.stage !== 'open') throw new Error('Nothing to doubt.');
    if (this.losing) throw new Error('Waiting for a card to be given up.');
    if (this.livesMode) {
      // Lives mode: the card flips right away.
      p.entry.status = 'challenged';
      this.settle('lives');
      return;
    }
    if (this.doubts[color] <= 0) throw new Error('No doubts left. You win one back every ' + DOUBT_RECHARGE + ' moves.');
    this.doubts[color]--;
    p.stage = 'challenged';
    p.entry.status = 'challenged';
    this.bump({ type: 'challenge', by: color });
  }

  reveal(color) {
    if (!this.guard(color)) return;
    const p = this.pending;
    if (!p || p.by !== color || p.stage !== 'challenged') throw new Error('Nothing to flip.');
    this.settle('flip');
  }

  double(color) {
    if (!this.guard(color)) return;
    const p = this.pending;
    if (!p || p.by !== color || p.stage !== 'challenged') throw new Error('Nothing to double.');
    p.stage = 'doubled';
    p.entry.doubled = true;
    this.bump({ type: 'double', by: color });
  }

  allIn(color) {
    if (!this.guard(color)) return;
    const p = this.pending;
    if (!p || p.by !== color || p.stage !== 'challenged') throw new Error('Nothing to go all in on.');
    if (this.allInWait(color) > 0) throw new Error('All in recharges ' + this.allInWait(color) + ' more moves.');
    this.allInAt[color] = this.moves[color];
    p.stage = 'allin';
    p.entry.allin = true;
    this.bump({ type: 'allin', by: color });
  }

  call(color) {
    if (!this.guard(color)) return;
    const p = this.pending;
    if (!p || p.by === color || (p.stage !== 'doubled' && p.stage !== 'allin')) throw new Error('Nothing to call.');
    this.settle(p.stage === 'allin' ? 'allin' : 'double');
  }

  fold(color) {
    if (!this.guard(color)) return;
    const p = this.pending;
    if (!p || p.by === color || p.stage !== 'allin') throw new Error('Nothing to fold.');
    p.entry.status = 'folded';
    const lost = this.loseCards(color, FOLD_LOSES);
    this.discardPlayed(p);
    this.pending = null;
    this.checkEnd(this.countPosition());
    this.bump({ type: 'fold', by: color, lost: lost.map((c) => c.id) });
  }

  // Moves still to make before this player may go all in again.
  allInWait(color) {
    return Math.max(0, this.allInAt[color] + ALLIN_RECHARGE - this.moves[color]);
  }

  // Pieces the winner of an all in may take: any of the loser's pieces but
  // the king worth no more than maxValue, as long as taking it does not
  // leave the side that just moved (who is not to move) in check, which
  // would be an illegal position.
  takeable(loser, maxValue = 99) {
    const ch = this.chess;
    const idle = other(ch.turn());
    const out = [];
    for (const row of ch.board()) {
      for (const sq of row) {
        if (!sq || sq.color !== loser || sq.type === 'k' || VALUE[sq.type] > maxValue) continue;
        const t = new Chess(ch.fen());
        t.remove(sq.square);
        let king = null;
        for (const r of t.board()) for (const q of r) if (q && q.type === 'k' && q.color === idle) king = q.square;
        if (king && t.isAttacked(king, other(idle))) continue;
        out.push(sq.square);
      }
    }
    return out;
  }

  takePiece(color, square) {
    if (!this.guard(color)) return;
    const k = this.picking;
    if (!k || k.by !== color) throw new Error('Nothing to take.');
    if (!k.squares.includes(square)) throw new Error('Pick one of their highlighted pieces.');
    const piece = this.chess.get(square);
    const f = new Chess(this.chess.fen());
    f.remove(square);
    const parts = f.fen().split(' ');
    parts[3] = '-';
    this.chess.load(parts.join(' '));
    this.picking = null;
    this.frames.push({ kind: 'take', fen: this.chess.fen(), square, piece: piece.type, color: k.from, by: color, entry: k.entry ? this.log.indexOf(k.entry) : null, hands: this.handTypes() });
    if (k.entry) k.entry.took = { square, piece: piece.type, from: k.from };
    this.checkEnd(this.countPosition());
    this.bump({ type: 'take', by: color, square, piece: piece.type, from: k.from });
  }

  // After an all in is called and the position settled: the winner takes a
  // piece, or, if the loser has none that can go, the loser pays in cards.
  startPick(winner, loser, entry, maxValue) {
    if (this.result) return null;
    const squares = this.takeable(loser, maxValue);
    if (!squares.length) return this.loseCards(loser, ALLIN_NO_PIECE_LOSES).map((c) => c.id);
    this.picking = { by: winner, from: loser, squares, entry };
    return null;
  }

  backOff(color) {
    if (!this.guard(color)) return;
    const p = this.pending;
    if (!p || p.by === color || p.stage !== 'doubled') throw new Error('Nothing to back off from.');
    p.entry.status = 'backed';
    const lost = this.loseCards(color, BACK_OFF_LOSES);
    this.discardPlayed(p);
    this.pending = null;
    this.checkEnd(this.countPosition());
    this.bump({ type: 'backoff', by: color, lost: lost.map((c) => c.id) });
  }

  // Flip the card on the table. Doubled stakes double both penalties; an
  // all in costs the loser a piece of the winner's choosing instead.
  settle(mode) {
    const p = this.pending;
    const doubter = other(p.by);
    const doubled = mode === 'double';
    const allin = mode === 'allin';
    const mult = doubled ? 2 : 1;
    const honest = isHonest(p.card.type, p.move.piece);
    p.entry.revealed = true;
    this.pending = null;
    this.discardPlayed(p);
    const base = { type: 'doubt', by: doubter, honest, doubled, allin, card: p.card, move: { from: p.move.from, to: p.move.to } };

    if (honest) {
      p.entry.status = 'honest';
      if (mode === 'lives') {
        this.checkEnd(this.countPosition());
        if (!this.result) this.losing = { by: doubter, entry: p.entry };
        this.bump({ ...base, lives: true, loser: doubter });
        return;
      }
      if (allin) {
        this.checkEnd(this.countPosition());
        const lost = this.startPick(p.by, doubter, p.entry, VALUE[p.move.piece]);
        this.bump({ ...base, lost: lost || [] });
        return;
      }
      const lost = this.loseCards(doubter, DOUBTER_LOSES * mult);
      this.checkEnd(this.countPosition());
      this.bump({ ...base, lost: lost.map((c) => c.id) });
      return;
    }

    p.entry.status = 'caught';
    // A right doubt is free: the doubt comes back.
    if (mode !== 'lives') this.doubts[doubter] = Math.min(DOUBTS_MAX, this.doubts[doubter] + 1);
    if (p.wasInCheck) {
      // Bluffing your way out of check: caught means the king falls.
      this.result = { winner: doubter, reason: 'Bluffed out of check and got caught' };
      this.bump(base);
      return;
    }

    // Undo the move. The liar loses the turn: the position goes back,
    // but it is now the doubter's move.
    const f = p.move.before.split(' ');
    f[1] = doubter;
    f[3] = '-';
    f[4] = String(Number(f[4]) + 1);
    if (doubter === 'w') f[5] = String(Number(f[5]) + 1);
    this.chess.load(f.join(' '));
    this.lastMove = null;
    const undo = { kind: 'undo', fen: this.chess.fen(), from: p.move.from, to: p.move.to, entry: this.log.indexOf(p.entry) };
    this.frames.push(undo);
    if (mode === 'lives') {
      undo.hands = this.handTypes();
      this.checkEnd(this.countPosition());
      if (!this.result) this.losing = { by: p.by, entry: p.entry };
      this.bump({ ...base, lives: true, loser: p.by });
      return;
    }
    if (allin) {
      undo.hands = this.handTypes();
      this.checkEnd(this.countPosition());
      const lost = this.startPick(doubter, p.by, p.entry, VALUE[p.move.piece]);
      this.bump({ ...base, lost: lost || [] });
      return;
    }
    const lost = this.loseCards(p.by, LIAR_LOSES * mult);
    undo.hands = this.handTypes(); // after the liar's penalty
    this.checkEnd(this.countPosition());
    this.bump({ ...base, lost: lost.map((c) => c.id) });
  }

  // Lives mode: the player who was wrong gives up a card of their choice.
  // It goes face-up in front of them and their hand size drops for good.
  giveUp(color, cardId) {
    if (!this.guard(color)) return;
    const L = this.losing;
    if (!L || L.by !== color) throw new Error('You have no card to give up.');
    const hand = this.hands[color];
    let card = null;
    if (hand.length) {
      const i = hand.findIndex((c) => c.id === cardId);
      if (i < 0) throw new Error('Pick a card from your hand.');
      [card] = hand.splice(i, 1);
      this.lost[color].push(card.type);
    }
    this.lives[color]--;
    if (L.entry) L.entry.lost = { color, card: card ? card.type : null };
    this.losing = null;
    if (this.lives[color] <= 0) this.result = { winner: other(color), reason: 'Out of lives' };
    this.bump({ type: 'giveup', by: color, card: card ? card.type : null, cardId: card ? card.id : null, lives: this.lives[color] });
  }

  resign(color) {
    if (this.result || (color !== 'w' && color !== 'b')) return;
    this.result = { winner: other(color), reason: 'Resignation' };
    this.picking = null;
    this.losing = null;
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

  // ----- saving and loading -----

  // A plain object that survives JSON. Entries in discard piles, the
  // pending move and the pick are stored as indexes into the log.
  toJSON() {
    const idx = (e) => (e ? this.log.indexOf(e) : -1);
    const deck = (d) => ({ draw: d.draw, discard: d.discard.map((x) => ({ card: x.card, entry: idx(x.entry) })), cycle: d.cycle, limits: d.limits });
    const p = this.pending;
    this.spend();
    return {
      v: 1,
      tc: this.tc,
      hard: this.hard,
      openSpec: this.openSpec,
      mode: this.mode,
      lives: this.lives,
      lost: this.lost,
      losing: this.losing ? { by: this.losing.by, entry: idx(this.losing.entry) } : null,
      clock: this.clock,
      running: this.running,
      started: this.started,
      fen: this.chess.fen(),
      decks: { w: deck(this.decks.w), b: deck(this.decks.b) },
      hands: this.hands,
      doubts: this.doubts,
      doubtCharge: this.doubtCharge,
      moves: this.moves,
      allInAt: this.allInAt,
      pending: p ? { by: p.by, card: p.card, move: { ...p.move }, wasInCheck: p.wasInCheck, entry: idx(p.entry), stage: p.stage } : null,
      picking: this.picking ? { ...this.picking, entry: idx(this.picking.entry) } : null,
      log: this.log,
      frames: this.frames,
      rep: [...this.rep],
      result: this.result,
      drawOffer: this.drawOffer,
      lastMove: this.lastMove,
      event: this.event,
      seq: this.seq,
      nextCardId,
    };
  }

  static fromJSON(o, opts = {}) {
    const g = new Game({ time: o.tc, hard: o.hard, openSpec: o.openSpec, mode: o.mode, now: opts.now });
    const at = (i) => (i >= 0 ? o.log[i] : null);
    g.chess.load(o.fen);
    g.log = o.log;
    g.frames = o.frames;
    g.rep = new Map(o.rep);
    const deck = (d) => ({ draw: d.draw, discard: d.discard.map((x) => ({ card: x.card, entry: at(x.entry) })), cycle: d.cycle, limits: d.limits || { ...DECK } });
    g.decks = { w: deck(o.decks.w), b: deck(o.decks.b) };
    g.hands = o.hands;
    if (o.doubts) g.doubts = o.doubts;
    if (o.doubtCharge) g.doubtCharge = o.doubtCharge;
    if (o.moves) g.moves = o.moves;
    if (o.allInAt) g.allInAt = o.allInAt;
    if (o.lives) g.lives = o.lives;
    if (o.lost) g.lost = o.lost;
    g.losing = o.losing ? { by: o.losing.by, entry: at(o.losing.entry) } : null;
    g.pending = o.pending ? { ...o.pending, entry: at(o.pending.entry) } : null;
    g.picking = o.picking ? { ...o.picking, entry: at(o.picking.entry) } : null;
    g.clock = o.clock;
    g.started = o.started;
    g.running = o.running;
    g.since = g.now(); // time the server was down is not charged
    g.result = o.result;
    g.drawOffer = o.drawOffer;
    g.lastMove = o.lastMove;
    g.event = o.event;
    g.seq = o.seq;
    nextCardId = Math.max(nextCardId, o.nextCardId || 0);
    return g;
  }

  // ----- the claim ledger -----

  // What anyone can work out about a player's deck since their last
  // reshuffle. Each card can be played at most once between reshuffles, so a
  // player can make at most 2 knight claims, 1 queen claim and so on, plus
  // two more claims of anything thanks to the two wild cards. Flipped cards count as
  // what they really were; unflipped claims count as what was claimed.
  ledger(color) {
    const cycle = this.decks[color].cycle;
    const max = this.decks[color].limits || DECK;
    const used = { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0, w: 0 };
    for (const e of this.log) {
      if (e.color !== color || e.cycle !== cycle) continue;
      if (e.revealed) used[e.card]++;
      else used[e.piece]++;
    }
    let over = 0;
    const rows = PIECES.map((t) => {
      over += Math.max(0, used[t] - max[t]);
      return { type: t, used: used[t], max: max[t] };
    });
    const wildLeft = max.w - used.w;
    return {
      cycle,
      rows,
      wildSeen: used.w,
      wildMax: max.w,
      // More claims than real cards: the wilds left can cover that many, past that it
      // is certain that at least one unflipped claim was a lie.
      overBy: over,
      sureLie: over > wildLeft,
      draw: this.decks[color].draw.length,
      discard: this.decks[color].discard.length,
    };
  }

  // In hard mode only deck sizes are shown until the game ends.
  ledgerView(color, peek) {
    const L = this.ledger(color);
    if (!this.hard || this.result || peek) return L;
    return { cycle: L.cycle, draw: L.draw, discard: L.discard, hidden: true };
  }

  // ----- what each seat may see -----

  view(color) {
    const ch = this.chess;
    const turn = ch.turn();
    const mine = color === 'w' || color === 'b';
    const peek = !mine && this.openSpec;
    const p = this.pending;
    const canMove = mine && !this.result && turn === color && (!p || p.stage === 'open') && !this.picking && !this.losing;
    const legal = canMove
      ? ch.moves({ verbose: true }).map((m) => ({ from: m.from, to: m.to, piece: m.piece, promotion: m.promotion || null }))
      : [];
    let king = null;
    if (ch.inCheck()) {
      for (const row of ch.board()) for (const sq of row) if (sq && sq.type === 'k' && sq.color === turn) king = sq.square;
    }
    return {
      seq: this.seq,
      you: mine ? color : null,
      fen: ch.fen(),
      turn,
      actor: this.result ? null : this.actor(),
      check: king,
      hand: mine ? this.hands[color] : [],
      openSpec: this.openSpec,
      hands: peek ? this.hands : null,
      handCounts: { w: this.hands.w.length, b: this.hands.b.length },
      pending: p
        ? {
            by: p.by,
            stage: p.stage,
            cardId: p.card.id,
            card: p.by === color || peek ? p.card.type : null,
            move: { from: p.move.from, to: p.move.to, san: p.move.san, piece: p.move.piece },
          }
        : null,
      legal,
      picking: this.picking ? { by: this.picking.by, from: this.picking.from, squares: this.picking.squares } : null,
      lastMove: this.lastMove,
      hard: this.hard,
      mode: this.mode,
      lives: this.livesMode ? this.lives : null,
      maxLives: LIVES,
      lost: this.livesMode ? this.lost : null,
      losing: this.losing ? { by: this.losing.by } : null,
      doubts: this.doubts,
      doubtCharge: this.doubtCharge,
      allInWait: { w: this.allInWait('w'), b: this.allInWait('b') },
      rules: { doubtsMax: DOUBTS_MAX, doubtRecharge: DOUBT_RECHARGE, allInRecharge: ALLIN_RECHARGE },
      ledger: { w: this.ledgerView('w', peek), b: this.ledgerView('b', peek) },
      // The full replay is only shown once the game is over, cards and all.
      history: this.result ? this.frames : null,
      // While playing, just the positions, so players can step back through
      // the moves. No hands or cards in it.
      trail: this.result ? null : this.frames.map((f) => ({ kind: f.kind, fen: f.fen, from: f.from, to: f.to, square: f.square, entry: f.entry })),
      log: this.log.map((e) => ({
        color: e.color,
        san: e.san,
        piece: e.piece,
        status: e.status,
        doubled: !!e.doubled,
        allin: !!e.allin,
        took: e.took || null,
        lost: e.lost || null,
        audited: e.audited,
        // A card is shown once it was flipped or audited, to the player who
        // played it, and to everyone when the game is over.
        card: e.revealed || e.audited || e.color === color || this.result || peek ? e.card : null,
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

module.exports = { Game, NAMES, DECK, VALUE, LIVES, other, normTime };

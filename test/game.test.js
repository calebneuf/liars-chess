// Plain-node checks of the Chess Deck rules. Run: npm test
const assert = require('assert');
const { Game, DECK } = require('../src/game');

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('ok -', name);
}
const other = (c) => (c === 'w' ? 'b' : 'w');
// Put a card of the given type into a hand and return its id.
function give(g, color, type) {
  const card = { id: 100000 + Math.floor(Math.random() * 1e6), type };
  g.hands[color].push(card);
  return card.id;
}
// Doubt the last move, and have the mover flip without doubling.
function doubtAndFlip(g, doubter) {
  g.doubt(doubter);
  g.reveal(other(doubter));
}

// ----- hands and the deck -----

test('hands start at 4 for White and 5 for Black', () => {
  const g = new Game();
  assert.strictEqual(g.hands.w.length, 4);
  assert.strictEqual(g.hands.b.length, 5);
});

test('each deck is a starting army plus an extra king and two wilds: 19 cards', () => {
  const g = new Game();
  for (const c of ['w', 'b']) {
    const all = [...g.hands[c], ...g.decks[c].draw];
    assert.strictEqual(all.length, 19);
    const count = {};
    for (const card of all) count[card.type] = (count[card.type] || 0) + 1;
    assert.deepStrictEqual(count, DECK);
  }
});

test('the draw pile shrinks with each move, cards stay in the deck after captures', () => {
  const g = new Game();
  const before = g.decks.w.draw.length;
  g.play('w', g.hands.w[0].id, 'e2', 'e4');
  assert.strictEqual(g.decks.w.draw.length, before - 2, 'White refills from 4 to 5 after playing');
  g.play('b', g.hands.b[0].id, 'd7', 'd5');
  g.play('w', g.hands.w[0].id, 'e4', 'd5'); // captures a pawn
  g.accept('b');
  const b = g.decks.b;
  const total = g.hands.b.length + b.draw.length + b.discard.length;
  assert.strictEqual(total, 19, 'a captured pawn keeps its card');
});

// ----- moves and doubts -----

test('honest move, accepted by replying', () => {
  const g = new Game();
  g.play('w', give(g, 'w', 'p'), 'e2', 'e4');
  assert.strictEqual(g.hands.w.length, 5, 'White refills to 5');
  g.play('b', give(g, 'b', 'p'), 'e7', 'e5');
  assert.strictEqual(g.log[0].status, 'accepted');
  assert.strictEqual(g.pending.by, 'b');
});

test('doubting an honest card costs the doubter one card and the move stands', () => {
  const g = new Game();
  g.play('w', give(g, 'w', 'n'), 'g1', 'f3');
  const before = g.hands.b.length;
  doubtAndFlip(g, 'b');
  assert.strictEqual(g.hands.b.length, before - 1);
  assert.strictEqual(g.chess.get('f3').type, 'n');
  assert.strictEqual(g.chess.turn(), 'b');
  assert.strictEqual(g.log[0].status, 'honest');
});

test('a caught bluff is undone, the liar loses the turn and 2 cards', () => {
  const g = new Game();
  g.play('w', give(g, 'w', 'q'), 'e2', 'e4'); // queen card on a pawn move
  doubtAndFlip(g, 'b');
  assert.strictEqual(g.chess.get('e2').type, 'p');
  assert.ok(!g.chess.get('e4'));
  assert.strictEqual(g.chess.turn(), 'b');
  assert.strictEqual(g.hands.w.length, 3);
  assert.strictEqual(g.log[0].status, 'caught');
  g.play('b', give(g, 'b', 'p'), 'd7', 'd5');
  assert.strictEqual(g.chess.get('d5').type, 'p');
});

test('caught bluffing out of check loses the game', () => {
  const h = new Game();
  const s2 = [['w', 'e2', 'e4'], ['b', 'f7', 'f5'], ['w', 'd1', 'h5']];
  for (const [c, f, t] of s2) h.play(c, give(h, c, f === 'd1' ? 'q' : 'p'), f, t);
  h.play('b', give(h, 'b', 'n'), 'g7', 'g6'); // blocks check with a knight card
  doubtAndFlip(h, 'w');
  assert.deepStrictEqual(h.result, { winner: 'w', reason: 'Bluffed out of check and got caught' });
});

test('checkmate only ends the game once the mating move is accepted', () => {
  const g = new Game();
  const seq = [['w', 'f2', 'f3', 'p'], ['b', 'e7', 'e5', 'p'], ['w', 'g2', 'g4', 'p']];
  for (const [c, f, t, k] of seq) g.play(c, give(g, c, k), f, t);
  g.play('b', give(g, 'b', 'r'), 'd8', 'h4'); // rook card on the queen: bluffed mate
  assert.ok(!g.result, 'no result while the card is on the table');
  doubtAndFlip(g, 'w');
  assert.ok(!g.result, 'caught: mate is undone');
  assert.strictEqual(g.chess.get('d8').type, 'q');
  assert.strictEqual(g.chess.turn(), 'w');

  const m = new Game();
  for (const [c, f, t, k] of seq) m.play(c, give(m, c, k), f, t);
  m.play('b', give(m, 'b', 'q'), 'd8', 'h4');
  m.accept('w');
  assert.deepStrictEqual(m.result, { winner: 'b', reason: 'Checkmate' });
});

test('illegal moves and wrong turns are refused', () => {
  const g = new Game();
  assert.throws(() => g.play('b', give(g, 'b', 'p'), 'e7', 'e5'), /Not your turn/);
  assert.throws(() => g.play('w', give(g, 'w', 'p'), 'e2', 'e5'), /Illegal/);
  assert.throws(() => g.play('w', 999999999, 'e2', 'e4'), /Pick a card/);
});

test('penalties never take the last card', () => {
  const g = new Game();
  g.play('w', give(g, 'w', 'q'), 'e2', 'e4');
  g.hands.w.splice(1); // leave White one card
  doubtAndFlip(g, 'b');
  assert.strictEqual(g.hands.w.length, 1);
});

// ----- double down -----

test('doubling: backing off costs the doubter 1 card, the card stays hidden', () => {
  const g = new Game();
  g.play('w', give(g, 'w', 'q'), 'e2', 'e4'); // a bluff
  const b = g.hands.b.length;
  g.doubt('b');
  assert.throws(() => g.play('b', give(g, 'b', 'p'), 'e7', 'e5'), /Settle the doubt/);
  g.double('w');
  g.backOff('b');
  assert.strictEqual(g.hands.b.length, b); // +1 given above, -1 penalty
  assert.strictEqual(g.chess.get('e4').type, 'p', 'move stands');
  assert.strictEqual(g.log[0].status, 'backed');
  assert.strictEqual(g.view('b').log[0].card, null, 'card stays secret');
});

test('doubling: a called bluff costs the liar 4 cards', () => {
  const g = new Game();
  g.play('w', give(g, 'w', 'q'), 'e2', 'e4');
  g.hands.w.push(...[1, 2].map(() => ({ id: Math.random(), type: 'p' }))); // 7 cards in hand
  g.doubt('b');
  g.double('w');
  g.call('b');
  assert.strictEqual(g.hands.w.length, 3);
  assert.ok(!g.chess.get('e4'));
});

test('doubling: calling an honest card costs the doubter 2 cards', () => {
  const g = new Game();
  g.play('w', give(g, 'w', 'p'), 'e2', 'e4');
  const b = g.hands.b.length;
  g.doubt('b');
  g.double('w');
  g.call('b');
  assert.strictEqual(g.hands.b.length, b - 2);
  assert.strictEqual(g.log[0].status, 'honest');
});

test('only the right player can take each step of a doubt', () => {
  const g = new Game();
  g.play('w', give(g, 'w', 'p'), 'e2', 'e4');
  assert.throws(() => g.doubt('w'), /Nothing to doubt/);
  g.doubt('b');
  assert.throws(() => g.double('b'), /Nothing to double/);
  assert.throws(() => g.accept('b'), /Nothing to accept/);
  g.double('w');
  assert.throws(() => g.call('w'), /Nothing to call/);
  assert.strictEqual(g.actor(), 'b');
});

// ----- all in -----

test('all in, honest card called: the mover takes one of the doubter pieces', () => {
  const g = new Game();
  g.play('w', give(g, 'w', 'p'), 'e2', 'e4');
  const b = g.hands.b.length;
  g.doubt('b');
  g.allIn('w');
  assert.strictEqual(g.actor(), 'b');
  assert.throws(() => g.fold('w'), /Nothing to fold/);
  g.call('b');
  assert.strictEqual(g.hands.b.length, b, 'no cards lost, a piece instead');
  assert.strictEqual(g.chess.get('e4').type, 'p', 'move stands');
  const v = g.view('w');
  assert.strictEqual(v.picking.by, 'w');
  assert.ok(v.picking.squares.includes('d8'));
  assert.ok(!v.picking.squares.includes('e8'), 'never the king');
  assert.deepStrictEqual(v.legal, [], 'nobody moves until the piece is taken');
  assert.throws(() => g.play('b', give(g, 'b', 'p'), 'e7', 'e5'), /taken/);
  assert.throws(() => g.takePiece('b', 'd1'), /Nothing to take/);
  assert.throws(() => g.takePiece('w', 'e1'), /highlighted/);
  g.takePiece('w', 'd8');
  assert.ok(!g.chess.get('d8'), 'queen gone');
  assert.strictEqual(g.chess.turn(), 'b');
  assert.deepStrictEqual(g.log[0].took, { square: 'd8', piece: 'q', from: 'b' });
  g.play('b', give(g, 'b', 'p'), 'e7', 'e5');
});

test('all in, bluff called: move undone and the doubter takes a liar piece', () => {
  const g = new Game();
  g.play('w', give(g, 'w', 'q'), 'e2', 'e4');
  g.doubt('b');
  g.allIn('w');
  g.call('b');
  assert.ok(!g.chess.get('e4'), 'move undone');
  assert.strictEqual(g.view('b').picking.by, 'b');
  g.takePiece('b', 'a1');
  assert.ok(!g.chess.get('a1'));
  assert.ok(!g.chess.fen().split(' ')[2].includes('Q'), 'castling right on that side gone');
});

test('folding against an all in costs 2 cards and the move stands', () => {
  const g = new Game();
  g.play('w', give(g, 'w', 'q'), 'e2', 'e4');
  const b = g.hands.b.length;
  g.doubt('b');
  g.allIn('w');
  g.fold('b');
  assert.strictEqual(g.hands.b.length, b - 2);
  assert.strictEqual(g.chess.get('e4').type, 'p');
  assert.strictEqual(g.log[0].status, 'folded');
  assert.strictEqual(g.view('b').log[0].card, null, 'card stays secret');
});

test('a piece that would leave the idle king in check cannot be taken', () => {
  const g = new Game();
  // Black (to move) rook on e8 is shielded from the White king on e1 by the
  // Black knight on e5. Taking that knight would leave White in check.
  g.chess.load('4r2k/8/8/4n3/8/8/8/4K2R b - - 0 1');
  assert.ok(!g.takeable('b').includes('e5'));
  assert.ok(g.takeable('b').includes('e8'));
});

test('all in clock: deciding and picking are free', () => {
  const { g, t } = clockGame(60000, 0);
  g.play('w', give(g, 'w', 'p'), 'e2', 'e4');
  g.play('b', give(g, 'b', 'p'), 'e7', 'e5');
  g.doubt('w');
  g.allIn('b');
  t.now += 20000;
  g.call('w');
  t.now += 20000;
  assert.strictEqual(g.running, null, 'picking is off the clock');
  g.takePiece('b', 'd1');
  assert.strictEqual(g.timeLeft('w'), 60000);
  assert.strictEqual(g.timeLeft('b'), 60000);
  assert.strictEqual(g.running, 'w');
});

// ----- ledger and audit -----

test('the ledger counts claims and spots a certain lie', () => {
  const g = new Game();
  // White makes three knight moves this cycle; Black just shuffles a knight.
  const moves = [['w', 'g1', 'f3'], ['b', 'g8', 'f6'], ['w', 'f3', 'g1'], ['b', 'f6', 'g8'], ['w', 'b1', 'c3']];
  for (const [c, f, t] of moves) g.play(c, give(g, c, 'p'), f, t);
  let l = g.view('b').ledger.w;
  assert.strictEqual(l.rows.find((r) => r.type === 'n').used, 3);
  assert.strictEqual(l.overBy, 1);
  assert.strictEqual(l.sureLie, false, 'a wild could explain one extra');
  g.play('b', give(g, 'b', 'p'), 'g8', 'f6');
  g.play('w', give(g, 'w', 'p'), 'c3', 'b1');
  l = g.view('b').ledger.w;
  assert.strictEqual(l.overBy, 2);
  assert.strictEqual(l.sureLie, false, 'two wilds could explain two extra');
  g.play('b', give(g, 'b', 'p'), 'b8', 'c6');
  g.play('w', give(g, 'w', 'p'), 'g1', 'h3');
  l = g.view('b').ledger.w;
  assert.strictEqual(l.overBy, 3);
  assert.strictEqual(l.sureLie, true);
});

test('a flipped card counts as what it really was', () => {
  const g = new Game();
  g.play('w', give(g, 'w', 'w'), 'g1', 'f3'); // wild on a knight move: honest
  doubtAndFlip(g, 'b');
  assert.strictEqual(g.log[0].status, 'honest', 'the wild is always honest');
  const l = g.ledger('w');
  assert.strictEqual(l.wildSeen, 1);
  assert.strictEqual(l.rows.find((r) => r.type === 'n').used, 0);
});

test('the audit flips the discard pile and charges uncaught lies', () => {
  const g = new Game();
  // Empty White's draw pile so the next refill triggers an audit.
  const d = g.decks.w;
  d.draw = [];
  d.discard = [
    { card: { id: 1, type: 'q' }, entry: { piece: 'p', san: 'e4', revealed: false } }, // uncaught lie
    { card: { id: 2, type: 'r' }, entry: { piece: 'n', san: 'Nf3', revealed: false } }, // uncaught lie
    { card: { id: 3, type: 'n' }, entry: { piece: 'n', san: 'Nc3', revealed: false } }, // honest
    { card: { id: 4, type: 'b' }, entry: { piece: 'p', san: 'd4', revealed: true } }, // already caught
    ...Array.from({ length: 6 }, (_, i) => ({ card: { id: 10 + i, type: 'p' }, entry: null })),
  ];
  g.play('w', g.hands.w[0].id, 'e2', 'e4');
  const a = g.event.audit;
  assert.ok(a, 'an audit happened');
  assert.strictEqual(a.lies, 2);
  assert.strictEqual(a.cost, 2);
  assert.strictEqual(g.hands.w.length, 3, 'refilled to 5, then lost 2');
  assert.strictEqual(g.decks.w.cycle, 2);
  assert.ok(d.discard.length === 2, 'the 2 lost cards start the new discard pile');
});

test('the audit cost is capped at 3', () => {
  const g = new Game();
  const d = g.decks.w;
  d.draw = [];
  d.discard = Array.from({ length: 8 }, (_, i) => ({ card: { id: i + 1, type: 'q' }, entry: { piece: 'p', san: 'x', revealed: false } }));
  g.play('w', g.hands.w[0].id, 'e2', 'e4');
  assert.strictEqual(g.event.audit.lies, 8);
  assert.strictEqual(g.event.audit.cost, 3);
});

test('audited cards become visible to the opponent', () => {
  const g = new Game();
  g.play('w', give(g, 'w', 'q'), 'e2', 'e4');
  g.accept('b');
  assert.strictEqual(g.view('b').log[0].card, null);
  g.decks.w.draw = [];
  g.play('b', give(g, 'b', 'p'), 'e7', 'e5');
  g.play('w', g.hands.w[0].id, 'd2', 'd4'); // needs a draw: triggers the audit
  assert.strictEqual(g.view('b').log[0].card, 'q');
  assert.strictEqual(g.view('b').log[0].audited, true);
});

// ----- what each seat sees -----

test('the view hides the opponent hand and face-down card', () => {
  const g = new Game();
  g.play('w', give(g, 'w', 'p'), 'e2', 'e4');
  const vb = g.view('b');
  assert.strictEqual(vb.pending.card, null);
  assert.strictEqual(vb.log[0].card, null);
  assert.ok(vb.hand.every((c) => g.hands.b.includes(c)));
  assert.ok(!JSON.stringify(vb).includes('"draw":['), 'no draw pile contents');
  assert.strictEqual(g.view('w').pending.card, 'p');
  assert.deepStrictEqual(g.view('spectator').hand, []);
});

test('threefold repetition is a draw', () => {
  const g = new Game();
  const shuffle = [['w', 'g1', 'f3'], ['b', 'g8', 'f6'], ['w', 'f3', 'g1'], ['b', 'f6', 'g8']];
  for (let i = 0; i < 2; i++) for (const [c, f, t] of shuffle) g.play(c, give(g, c, 'n'), f, t);
  g.accept('w');
  assert.deepStrictEqual(g.result, { winner: null, reason: 'Threefold repetition' });
});

// ----- clocks, with a fake time source -----
function clockGame(base, inc) {
  const t = { now: 1000 };
  const g = new Game({ time: { base, inc }, now: () => t.now });
  return { g, t };
}

test('no clock unless a time control is given', () => {
  assert.strictEqual(new Game().view('w').clock, null);
  assert.strictEqual(new Game({ time: { base: 5, inc: 0 } }).clock, null, 'absurd values mean no clock');
});

test('clock waits for White, then charges whoever must act and adds increment', () => {
  const { g, t } = clockGame(60000, 2000);
  t.now += 30000;
  g.play('w', give(g, 'w', 'p'), 'e2', 'e4');
  assert.strictEqual(g.timeLeft('w'), 60000, 'no increment and no charge on the first move');
  assert.strictEqual(g.running, 'b');
  t.now += 10000;
  g.play('b', give(g, 'b', 'p'), 'e7', 'e5');
  assert.strictEqual(g.timeLeft('b'), 52000, '60s - 10s + 2s');
  t.now += 4000;
  g.doubt('w');
  assert.strictEqual(g.timeLeft('w'), 56000);
  assert.strictEqual(g.running, null, 'bluff decisions are off the clock');
  t.now += 3000;
  g.double('b');
  assert.strictEqual(g.timeLeft('b'), 52000, 'deciding to double cost nothing');
  assert.strictEqual(g.running, null);
  t.now += 9000;
  g.call('w');
  assert.strictEqual(g.timeLeft('w'), 56000, 'deciding to call cost nothing');
  assert.strictEqual(g.running, 'w', 'clock runs again once the doubt is settled');
});

test('running out of time loses', () => {
  const { g, t } = clockGame(20000, 0);
  g.play('w', give(g, 'w', 'p'), 'e2', 'e4');
  t.now += 21000;
  assert.ok(g.checkFlag());
  assert.deepStrictEqual(g.result, { winner: 'w', reason: 'Time out' });
  assert.strictEqual(g.running, null);
});

test('a move after the flag fell is not played', () => {
  const { g, t } = clockGame(20000, 0);
  g.play('w', give(g, 'w', 'p'), 'e2', 'e4');
  t.now += 25000;
  g.play('b', give(g, 'b', 'p'), 'e7', 'e5');
  assert.strictEqual(g.result.reason, 'Time out');
  assert.ok(!g.chess.get('e5'));
});

test('time out against a bare king is a draw', () => {
  const h = clockGame(20000, 0);
  h.g.chess.load('4k3/4p3/8/8/8/8/8/4K3 w - - 0 1');
  h.g.play('w', give(h.g, 'w', 'k'), 'e1', 'd1');
  h.g.accept('b');
  h.t.now += 30000;
  h.g.checkFlag();
  assert.deepStrictEqual(h.g.result, { winner: null, reason: 'Time out vs insufficient material' });
});

test('hard mode hides the ledger until the game ends', () => {
  const g = new Game({ hard: true });
  g.play('w', g.hands.w[0].id, 'e2', 'e4');
  const L = g.view('b').ledger.w;
  assert.strictEqual(L.hidden, true);
  assert.strictEqual(L.rows, undefined);
  assert.strictEqual(typeof L.draw, 'number');
  assert.strictEqual(g.view('b').hard, true);
  g.resign('b');
  assert.ok(Array.isArray(g.view('b').ledger.w.rows));
  assert.ok(Array.isArray(new Game().view('w').ledger.w.rows));
});

test('the review history records moves, undone bluffs and taken pieces, after the game only', () => {
  const g = new Game();
  g.play('w', give(g, 'w', 'q'), 'e2', 'e4'); // a lie
  g.doubt('b');
  g.allIn('w');
  g.call('b'); // caught: undone, Black takes a piece
  g.takePiece('b', 'a1');
  g.play('b', give(g, 'b', 'p'), 'e7', 'e5');
  assert.strictEqual(g.view('w').history, null, 'hidden while playing');
  g.resign('w');
  const h = g.view('w').history;
  assert.deepStrictEqual(h.map((f) => f.kind), ['start', 'move', 'undo', 'take', 'move']);
  assert.strictEqual(h[1].to, 'e4');
  assert.strictEqual(h[3].square, 'a1');
  assert.strictEqual(g.view('w').log[h[1].entry].status, 'caught');
  assert.strictEqual(g.view('w').log[h[1].entry].card, 'q');
  assert.strictEqual(h[0].hands.w.length, 4, 'start: White holds 4');
  assert.strictEqual(h[1].hands.w[h[1].played], 'q', 'move: the hand before, and which card was played');
  assert.ok(Array.isArray(h[2].hands.b));
});

test('a game survives a save and load mid-doubt', () => {
  const { g, t } = clockGame(60000, 0);
  g.play('w', give(g, 'w', 'q'), 'e2', 'e4');
  g.play('b', give(g, 'b', 'p'), 'e7', 'e5');
  g.doubt('w');
  t.now += 5000;
  const saved = JSON.parse(JSON.stringify(g));
  const h = Game.fromJSON(saved, { now: () => t.now });
  assert.strictEqual(h.pending.stage, 'challenged');
  assert.strictEqual(h.pending.entry, h.log[1]);
  assert.deepStrictEqual(h.view('w').hand, g.view('w').hand);
  t.now += 60000;
  assert.strictEqual(h.timeLeft('w'), g.timeLeft('w'), 'paused decision clock restored');
  h.allIn('b');
  h.call('w');
  assert.ok(h.picking, 'all in continues after loading');
  h.takePiece('b', 'd1');
  assert.strictEqual(h.decks.b.discard.some((x) => x.entry === h.log[1]), true, 'discard still points at the log');
});

test('open spectators see every card live, players and normal spectators do not', () => {
  const g = new Game({ openSpec: true, hard: true });
  g.play('w', give(g, 'w', 'q'), 'e2', 'e4');
  const sp = g.view('spectator');
  assert.strictEqual(sp.pending.card, 'q');
  assert.strictEqual(sp.log[0].card, 'q');
  assert.strictEqual(sp.hands.w.length, g.hands.w.length);
  assert.ok(Array.isArray(sp.ledger.w.rows), 'ledger shown even in hard mode');
  const b = g.view('b');
  assert.strictEqual(b.pending.card, null);
  assert.strictEqual(b.hands, null);
  assert.strictEqual(b.log[0].card, null);
  const plain = new Game();
  plain.play('w', give(plain, 'w', 'q'), 'e2', 'e4');
  assert.strictEqual(plain.view('spectator').pending.card, null);
  assert.strictEqual(plain.view('spectator').hands, null);
  assert.strictEqual(Game.fromJSON(JSON.parse(JSON.stringify(g))).openSpec, true);
});

console.log(`\n${passed} passed`);

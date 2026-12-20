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

test('all in, honest pawn card called: the mover takes one of the doubter pawns', () => {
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
  assert.ok(v.picking.squares.includes('d7'));
  assert.ok(!v.picking.squares.includes('d8'), 'a pawn claim cannot take the queen');
  assert.ok(!v.picking.squares.includes('g8'), 'or a knight');
  assert.ok(!v.picking.squares.includes('e8'), 'never the king');
  assert.deepStrictEqual(v.legal, [], 'nobody moves until the piece is taken');
  assert.throws(() => g.play('b', give(g, 'b', 'p'), 'e7', 'e5'), /taken/);
  assert.throws(() => g.takePiece('b', 'd1'), /Nothing to take/);
  assert.throws(() => g.takePiece('w', 'e1'), /highlighted/);
  assert.throws(() => g.takePiece('w', 'd8'), /highlighted/);
  g.takePiece('w', 'd7');
  assert.ok(!g.chess.get('d7'), 'pawn gone');
  assert.strictEqual(g.chess.turn(), 'b');
  assert.deepStrictEqual(g.log[0].took, { square: 'd7', piece: 'p', from: 'b' });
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
  assert.ok(!g.view('b').picking.squares.includes('a1'), 'capped by the pawn claim');
  g.takePiece('b', 'a2');
  assert.ok(!g.chess.get('a2'));
});

test('a queen claim can take anything but the king; removing a rook ends its castling', () => {
  const g = new Game();
  g.chess.load('rnbqkbnr/pppppppp/8/8/8/4P3/PPPP1PPP/RNBQKBNR w KQkq - 0 1');
  g.play('w', give(g, 'w', 'q'), 'd1', 'g4');
  g.doubt('b');
  g.allIn('w');
  g.call('b');
  const sq = g.view('w').picking.squares;
  assert.ok(sq.includes('d8') && sq.includes('a8'));
  g.takePiece('w', 'a8');
  assert.ok(!g.chess.fen().split(' ')[2].includes('q'), 'castling right on that side gone');
});

test('all in recharges after 10 of your own moves', () => {
  const g = new Game();
  g.play('w', give(g, 'w', 'p'), 'e2', 'e4');
  g.doubt('b');
  g.allIn('w');
  g.fold('b');
  assert.strictEqual(g.view('w').allInWait.w, 10);
  g.play('b', give(g, 'b', 'p'), 'e7', 'e5');
  g.play('w', give(g, 'w', 'n'), 'g1', 'f3');
  g.doubt('b');
  assert.throws(() => g.allIn('w'), /recharges 9 more/);
  g.double('w');
});

test('doubts: 3 in reserve, a right doubt is refunded, one back every 5 moves', () => {
  const g = new Game();
  const bounce = [['g1', 'f3', 'g8', 'f6'], ['f3', 'g1', 'f6', 'g8']];
  // Three honest moves doubted: Black spends all 3 doubts.
  for (let i = 0; i < 3; i++) {
    const [a, b, c, d] = bounce[i % 2];
    g.play('w', give(g, 'w', 'n'), a, b);
    g.doubt('b');
    g.reveal('w');
    if (i < 2) g.play('b', give(g, 'b', 'n'), c, d);
  }
  assert.strictEqual(g.doubts.b, 0);
  g.play('b', give(g, 'b', 'n'), 'g8', 'f6');
  g.play('w', give(g, 'w', 'q'), 'e2', 'e4'); // a lie
  assert.throws(() => g.doubt('b'), /No doubts left/);
  // Black has made 3 moves; two more win a doubt back.
  g.play('b', give(g, 'b', 'p'), 'e7', 'e6');
  g.play('w', give(g, 'w', 'p'), 'd2', 'd3');
  g.play('b', give(g, 'b', 'p'), 'd7', 'd6');
  assert.strictEqual(g.doubts.b, 1);
  g.play('w', give(g, 'w', 'q'), 'c2', 'c3'); // another lie
  g.doubt('b');
  g.reveal('w');
  assert.strictEqual(g.doubts.b, 1, 'a right doubt comes back');
});

test('at a reshuffle, cards of captured pieces leave the deck and the ledger follows', () => {
  const g = new Game();
  // White has lost the queen and both rooks.
  g.chess.load('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/1NB1KBN1 w kq - 0 1');
  const d = g.decks.w;
  d.discard.push(...d.draw.map((card) => ({ card, entry: null })));
  d.draw = [];
  g.play('w', g.hands.w[0].id, 'e2', 'e4');
  const r = g.event.reshuffled;
  assert.ok(r, 'reshuffled');
  const all = [...d.draw, ...g.hands.w].map((c) => c.type);
  const count = (t) => all.filter((x) => x === t).length + d.discard.filter((x) => x.card.type === t).length;
  assert.ok(count('q') <= 1 && count('r') <= 2);
  const table = g.pending.card.type;
  assert.strictEqual(g.decks.w.limits.k + (table === 'k' ? 1 : 0), 2, 'kings stay');
  assert.strictEqual(g.decks.w.limits.w + (table === 'w' ? 1 : 0), 2, 'wilds stay');
  const inHand = (t) => g.hands.w.filter((c) => c.type === t).length;
  assert.strictEqual(g.decks.w.limits.q, inHand('q') + d.draw.filter((c) => c.type === 'q').length);
  assert.ok(r.removed.length >= 1);
  assert.strictEqual(g.ledger('w').rows.find((x) => x.type === 'q').max, g.decks.w.limits.q);
});

test('a promoted piece gets its own card at the next reshuffle', () => {
  const g = new Game();
  g.chess.load('4k3/8/8/8/8/8/8/QQ2K3 w - - 0 1');
  const d = g.decks.w;
  d.discard.push(...d.draw.map((card) => ({ card, entry: null })));
  d.draw = [];
  g.play('w', g.hands.w.find((c) => c.type !== 'q').id, 'e1', 'd2');
  assert.strictEqual(g.decks.w.limits.q, 2, 'two queens on the board, two queen cards');
  assert.strictEqual(g.decks.w.draw.filter((c) => c.type === 'p').length, 0, 'no pawn cards shuffled back in');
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
  g.takePiece('b', 'd2');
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

test('a reshuffle refills the deck and costs nothing, bluffs stay secret', () => {
  const g = new Game();
  g.play('w', give(g, 'w', 'q'), 'e2', 'e4'); // an uncaught lie
  g.accept('b');
  g.decks.w.draw = [];
  g.play('b', give(g, 'b', 'p'), 'e7', 'e5');
  const cycle = g.decks.w.cycle;
  g.play('w', g.hands.w[0].id, 'd2', 'd4'); // needs a draw: reshuffles
  assert.ok(g.event.reshuffled, 'reshuffled');
  assert.strictEqual(g.decks.w.cycle, cycle + 1);
  assert.strictEqual(g.hands.w.length, 5, 'full hand, no penalty');
  assert.strictEqual(g.view('b').log[0].card, null, 'the bluff stays hidden');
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
  g.takePiece('b', 'a2');
  g.play('b', give(g, 'b', 'p'), 'e7', 'e5');
  assert.strictEqual(g.view('w').history, null, 'hidden while playing');
  g.resign('w');
  const h = g.view('w').history;
  assert.deepStrictEqual(h.map((f) => f.kind), ['start', 'move', 'undo', 'take', 'move']);
  assert.strictEqual(h[1].to, 'e4');
  assert.strictEqual(h[3].square, 'a2');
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
  assert.strictEqual(h.doubts.w, 2, 'doubts survive the save');
  h.takePiece('b', 'd2');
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

// ----- lives mode -----

test('lives mode: 6 lives, hands of 6 (White starts with 5)', () => {
  const g = new Game({ mode: 'lives' });
  assert.strictEqual(g.view('w').mode, 'lives');
  assert.deepStrictEqual(g.view('w').lives, { w: 6, b: 6 });
  assert.strictEqual(g.hands.w.length, 5);
  assert.strictEqual(g.hands.b.length, 6);
  g.play('w', g.hands.w[0].id, 'e2', 'e4');
  assert.strictEqual(g.hands.w.length, 6, 'draws back up to 6');
  assert.strictEqual(new Game().view('w').lives, null, 'classic has no lives');
});

test('lives mode: a caught lie flips at once, is undone, and the liar gives up a card of their choice', () => {
  const g = new Game({ mode: 'lives' });
  g.play('w', give(g, 'w', 'q'), 'e2', 'e4'); // a lie
  g.doubt('b');
  assert.strictEqual(g.pending, null, 'no double or all in step');
  assert.strictEqual(g.chess.get('e2').type, 'p', 'move undone');
  assert.strictEqual(g.chess.turn(), 'b', 'liar loses the turn');
  assert.deepStrictEqual(g.view('b').losing, { by: 'w' });
  assert.strictEqual(g.view('b').legal.length, 0, 'Black waits while White picks');
  assert.throws(() => g.play('b', g.hands.b[0].id, 'e7', 'e5'), /given up/);
  const pick = g.hands.w.find((c) => c.type !== 'q');
  g.giveUp('w', pick.id);
  assert.strictEqual(g.lives.w, 5);
  assert.deepStrictEqual(g.view('b').lost.w, [pick.type], 'face-up for everyone');
  assert.ok(!g.hands.w.some((c) => c.id === pick.id));
  assert.strictEqual(g.view('b').log[0].lost.card, pick.type);
  g.play('b', g.hands.b[0].id, 'e7', 'e5');
  assert.strictEqual(g.hands.b.length, 6);
});

test('lives mode: a wrong doubt costs the doubter a life, and doubts are unlimited', () => {
  const g = new Game({ mode: 'lives' });
  for (let i = 0; i < 4; i++) {
    const [f, t] = i % 2 ? ['g8', 'f6'] : ['f6', 'g8'];
    const [wf, wt] = i % 2 ? ['f3', 'g1'] : ['g1', 'f3'];
    g.play('w', give(g, 'w', 'n'), wf, wt); // honest
    g.doubt('b');
    g.giveUp('b', g.hands.b[0].id);
    g.play('b', give(g, 'b', 'n'), i % 2 ? 'f6' : 'g8', i % 2 ? 'g8' : 'f6');
  }
  assert.strictEqual(g.lives.b, 2);
  assert.strictEqual(g.lost.b.length, 4);
});

test('lives mode: at 0 lives you lose', () => {
  const g = new Game({ mode: 'lives' });
  g.lives.w = 1;
  g.play('w', give(g, 'w', 'q'), 'e2', 'e4');
  g.doubt('b');
  g.giveUp('w', g.hands.w[0].id);
  assert.strictEqual(g.result.winner, 'b');
  assert.strictEqual(g.result.reason, 'Out of lives');
});

test('lives mode: a given-up card never comes back at a reshuffle', () => {
  const g = new Game({ mode: 'lives' });
  g.lost.w = ['n'];
  g.hands.w = [];
  g.decks.w.discard = Object.entries(DECK).flatMap(([type, n]) => Array.from({ length: n }, (_, i) => ({ card: { id: 900000 + i + type.charCodeAt(0) * 100, type }, entry: null })));
  g.decks.w.discard = g.decks.w.discard.filter((x, i, a) => !(x.card.type === 'n' && a.findIndex((y) => y.card.type === 'n') === i));
  g.decks.w.draw = [];
  g.reshuffle('w');
  assert.strictEqual(g.decks.w.draw.filter((c) => c.type === 'n').length, 1, 'still one knight card');
  assert.strictEqual(g.decks.w.limits.n, 1);
});

test('lives mode: clocks stop while a card is being given up, and it saves and loads', () => {
  let now = 0;
  const g = new Game({ mode: 'lives', time: { base: 60000, inc: 0 }, now: () => now });
  g.play('w', give(g, 'w', 'q'), 'e2', 'e4');
  now += 1000;
  g.doubt('b');
  assert.strictEqual(g.running, null);
  const h = Game.fromJSON(JSON.parse(JSON.stringify(g)), { now: () => now });
  assert.strictEqual(h.mode, 'lives');
  assert.deepStrictEqual(h.losing.by, 'w');
  h.giveUp('w', h.hands.w[0].id);
  assert.strictEqual(h.lives.w, 5);
  assert.strictEqual(h.running, 'b');
});

console.log(`\n${passed} passed`);

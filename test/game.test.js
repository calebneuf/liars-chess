// Plain-node checks of the Order Cards rules. Run: npm test
const assert = require('assert');
const { Game } = require('../src/game');

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('ok -', name);
}
// Put a card of the given type into a hand and return its id.
function give(g, color, type) {
  const card = { id: 100000 + Math.floor(Math.random() * 1e6), type };
  g.hands[color].push(card);
  return card.id;
}

test('hands start at 4 for White and 5 for Black', () => {
  const g = new Game();
  assert.strictEqual(g.hands.w.length, 4);
  assert.strictEqual(g.hands.b.length, 5);
});

test('honest move, accepted by replying', () => {
  const g = new Game();
  g.play('w', give(g, 'w', 'p'), 'e2', 'e4');
  assert.strictEqual(g.hands.w.length, 5, 'White refills to 5');
  assert.ok(g.pending);
  g.play('b', give(g, 'b', 'p'), 'e7', 'e5');
  assert.strictEqual(g.log[0].status, 'accepted');
  assert.strictEqual(g.pending.by, 'b');
});

test('doubting an honest card costs the doubter one card and the move stands', () => {
  const g = new Game();
  g.play('w', give(g, 'w', 'n'), 'g1', 'f3');
  const before = g.hands.b.length;
  g.doubt('b');
  assert.strictEqual(g.hands.b.length, before - 1);
  assert.strictEqual(g.chess.get('f3').type, 'n');
  assert.strictEqual(g.chess.turn(), 'b');
  assert.strictEqual(g.log[0].status, 'honest');
});

test('a caught bluff is undone, the liar loses the turn and 2 cards', () => {
  const g = new Game();
  g.play('w', give(g, 'w', 'q'), 'e2', 'e4'); // queen card on a pawn move
  g.doubt('b');
  assert.strictEqual(g.chess.get('e2').type, 'p');
  assert.ok(!g.chess.get('e4'));
  assert.strictEqual(g.chess.turn(), 'b');
  assert.strictEqual(g.hands.w.length, 3);
  assert.strictEqual(g.log[0].status, 'caught');
  // Black can now play normally.
  g.play('b', give(g, 'b', 'p'), 'd7', 'd5');
  assert.strictEqual(g.chess.get('d5').type, 'p');
});

test('caught bluffing out of check loses the game', () => {
  const g = new Game();
  // 1. e4 f6 2. d4 g5?? 3. Qh5+ ...
  const seq = [['w', 'e2', 'e4'], ['b', 'f7', 'f6'], ['w', 'd2', 'd4'], ['b', 'g7', 'g5']];
  for (const [c, f, t] of seq) g.play(c, give(g, c, 'p'), f, t);
  g.play('w', give(g, 'w', 'q'), 'd1', 'h5'); // that is checkmate already, so test a check instead
  g.accept('b');
  assert.ok(g.result && g.result.reason === 'Checkmate' && g.result.winner === 'w');

  const h = new Game();
  const s2 = [['w', 'e2', 'e4'], ['b', 'f7', 'f5'], ['w', 'd1', 'h5']];
  for (const [c, f, t] of s2) h.play(c, give(h, c, f === 'd1' ? 'q' : 'p'), f, t);
  // Black is in check and blocks with g6 using a knight card: a bluff.
  h.play('b', give(h, 'b', 'n'), 'g7', 'g6');
  h.doubt('w');
  assert.deepStrictEqual(h.result, { winner: 'w', reason: 'Bluffed out of check and got caught' });
});

test('checkmate only ends the game once the mating move is accepted', () => {
  const g = new Game();
  const seq = [['w', 'f2', 'f3', 'p'], ['b', 'e7', 'e5', 'p'], ['w', 'g2', 'g4', 'p']];
  for (const [c, f, t, k] of seq) g.play(c, give(g, c, k), f, t);
  g.play('b', give(g, 'b', 'r'), 'd8', 'h4'); // rook card on the queen: bluffed mate
  assert.ok(!g.result, 'no result while the card is on the table');
  g.doubt('w');
  assert.ok(!g.result, 'caught: mate is undone');
  assert.strictEqual(g.chess.get('d8').type, 'q');
  assert.strictEqual(g.chess.turn(), 'w');
});

test('illegal moves and wrong turns are refused', () => {
  const g = new Game();
  assert.throws(() => g.play('b', give(g, 'b', 'p'), 'e7', 'e5'), /Not your turn/);
  assert.throws(() => g.play('w', give(g, 'w', 'p'), 'e2', 'e5'), /Illegal/);
  assert.throws(() => g.play('w', 999999999, 'e2', 'e4'), /Pick a card/);
});

test('the view hides the opponent hand and face-down card', () => {
  const g = new Game();
  g.play('w', give(g, 'w', 'p'), 'e2', 'e4');
  const vb = g.view('b');
  assert.strictEqual(vb.pending.card, null);
  assert.strictEqual(vb.log[0].card, null);
  assert.ok(vb.hand.every((c) => g.hands.b.includes(c)));
  assert.ok(!JSON.stringify(vb).includes('"hands"'));
  assert.strictEqual(g.view('w').pending.card, 'p');
  assert.deepStrictEqual(g.view('spectator').hand, []);
});

test('draws come only from piece types still on the board', () => {
  const g = new Game();
  g.chess.load('4k3/8/8/8/8/8/8/R3K3 w - - 0 1');
  for (let i = 0; i < 200; i++) assert.ok(['r', 'k'].includes(g.drawCard('w').type));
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

test('clock waits for White, then charges the side to move and adds increment', () => {
  const { g, t } = clockGame(60000, 2000);
  t.now += 30000; // White thinks for 30s before the first move: free
  g.play('w', give(g, 'w', 'p'), 'e2', 'e4');
  assert.strictEqual(g.timeLeft('w'), 60000, 'no increment and no charge on the first move');
  assert.strictEqual(g.running, 'b');
  t.now += 10000;
  g.play('b', give(g, 'b', 'p'), 'e7', 'e5');
  assert.strictEqual(g.timeLeft('b'), 52000, '60s - 10s + 2s');
  t.now += 4000;
  g.doubt('w'); // White is on the clock while deciding
  assert.strictEqual(g.timeLeft('w'), 56000);
  assert.strictEqual(g.running, 'w');
});

test('running out of time loses', () => {
  const { g, t } = clockGame(20000, 0);
  g.play('w', give(g, 'w', 'p'), 'e2', 'e4');
  t.now += 21000;
  assert.ok(g.checkFlag());
  assert.deepStrictEqual(g.result, { winner: 'w', reason: 'Time out' });
  assert.strictEqual(g.running, null);
  assert.strictEqual(g.timeLeft('b'), 0);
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
  const { g, t } = clockGame(20000, 0);
  g.chess.load('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1');
  g.play('w', give(g, 'w', 'p'), 'e2', 'e3');
  t.now += 30000; // Black flags, but White has a pawn: White wins
  g.checkFlag();
  assert.strictEqual(g.result.winner, 'w');
  const h = clockGame(20000, 0);
  h.g.chess.load('4k3/4p3/8/8/8/8/8/4K3 w - - 0 1');
  h.g.play('w', give(h.g, 'w', 'k'), 'e1', 'd1');
  h.g.accept('b');
  h.t.now += 30000; // Black flags with only a king for White
  h.g.checkFlag();
  assert.deepStrictEqual(h.g.result, { winner: null, reason: 'Time out vs insufficient material' });
});

console.log(`\n${passed} passed`);

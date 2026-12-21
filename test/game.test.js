// Plain-node checks of the Liar's Chess rules. Run: npm test
const assert = require('assert');
const { Game, DECK } = require('../src/game');

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('ok -', name);
  } catch (e) {
    failed++;
    console.log('FAIL -', name, '\n   ', e.message);
  }
}
const other = (c) => (c === 'w' ? 'b' : 'w');
// Put a card of the given type into a hand and return its id.
function give(g, color, type) {
  const card = { id: 100000 + Math.floor(Math.random() * 1e6), type };
  g.hands[color].push(card);
  return card.id;
}
// Doubt the last move: the card flips at once.
function doubtAndFlip(g, doubter) {
  g.doubt(doubter);
}

// ----- hands and the deck -----

test('hands start at 5 for White and 6 for Black', () => {
  const g = new Game();
  assert.strictEqual(g.hands.w.length, 5);
  assert.strictEqual(g.hands.b.length, 6);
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
  assert.strictEqual(g.hands.w.length, 6, 'White refills to 6');
  g.play('b', give(g, 'b', 'p'), 'e7', 'e5');
  assert.strictEqual(g.log[0].status, 'accepted');
  assert.strictEqual(g.pending.by, 'b');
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

// ----- double down -----

// ----- all in -----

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
  assert.strictEqual(g.hands.w.length, 6, 'full hand, no penalty');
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
  g.doubt('w'); // honest: White was wrong and gives up a card
  assert.strictEqual(g.timeLeft('w'), 56000);
  assert.strictEqual(g.running, null, 'picking a card to give up is off the clock');
  t.now += 9000;
  g.giveUp('w', g.hands.w[0].id);
  assert.strictEqual(g.timeLeft('w'), 56000, 'picking cost nothing');
  assert.strictEqual(g.running, 'w', 'clock runs again once the card is given up');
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

test('the review history records moves and undone bluffs, after the game only', () => {
  const g = new Game();
  g.play('w', give(g, 'w', 'q'), 'e2', 'e4'); // a lie
  g.doubt('b'); // caught: undone
  g.giveUp('w', g.hands.w.find((c) => c.type !== 'q').id);
  g.play('b', give(g, 'b', 'p'), 'e7', 'e5');
  assert.strictEqual(g.view('w').history, null, 'hidden while playing');
  g.resign('w');
  const h = g.view('w').history;
  assert.deepStrictEqual(h.map((f) => f.kind), ['start', 'move', 'undo', 'move']);
  assert.strictEqual(h[1].to, 'e4');
  assert.strictEqual(g.view('w').log[h[1].entry].status, 'caught');
  assert.strictEqual(g.view('w').log[h[1].entry].card, 'q');
  assert.strictEqual(h[0].hands.w.length, 5, 'start: White holds 5');
  assert.strictEqual(h[1].hands.w[h[1].played], 'q', 'move: the hand before, and which card was played');
  assert.ok(Array.isArray(h[2].hands.b));
});

test('a game survives a save and load with a card on the table', () => {
  const { g, t } = clockGame(60000, 0);
  g.play('w', give(g, 'w', 'q'), 'e2', 'e4');
  g.play('b', give(g, 'b', 'p'), 'e7', 'e5');
  t.now += 5000;
  const saved = JSON.parse(JSON.stringify(g));
  const h = Game.fromJSON(saved, { now: () => t.now });
  assert.strictEqual(h.pending.entry, h.log[1]);
  assert.deepStrictEqual(h.view('w').hand, g.view('w').hand);
  h.doubt('w'); // honest pawn: White loses a life
  assert.strictEqual(h.losing.by, 'w');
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

test('6 lives, hands of 6 (White starts with 5)', () => {
  const g = new Game({ mode: 'lives' });
  assert.deepStrictEqual(g.view('w').lives, { w: 6, b: 6 });
  assert.strictEqual(g.hands.w.length, 5);
  assert.strictEqual(g.hands.b.length, 6);
  g.play('w', g.hands.w[0].id, 'e2', 'e4');
  assert.strictEqual(g.hands.w.length, 6, 'draws back up to 6');
});

test('a caught lie flips at once, is undone, and the liar gives up a card of their choice', () => {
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

test('a wrong doubt costs the doubter a life, and doubts are unlimited', () => {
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

test('at 0 lives you lose', () => {
  const g = new Game({ mode: 'lives' });
  g.lives.w = 1;
  g.play('w', give(g, 'w', 'q'), 'e2', 'e4');
  g.doubt('b');
  g.giveUp('w', g.hands.w[0].id);
  assert.strictEqual(g.result.winner, 'b');
  assert.strictEqual(g.result.reason, 'Out of lives');
});

test('a given-up card never comes back at a reshuffle', () => {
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

test('clocks stop while a card is being given up, and it saves and loads', () => {
  let now = 0;
  const g = new Game({ mode: 'lives', time: { base: 60000, inc: 0 }, now: () => now });
  g.play('w', give(g, 'w', 'q'), 'e2', 'e4');
  now += 1000;
  g.doubt('b');
  assert.strictEqual(g.running, null);
  const h = Game.fromJSON(JSON.parse(JSON.stringify(g)), { now: () => now });
  assert.deepStrictEqual(h.losing.by, 'w');
  h.giveUp('w', h.hands.w[0].id);
  assert.strictEqual(h.lives.w, 5);
  assert.strictEqual(h.running, 'b');
});

test('a refused move does not accept the opponent\'s pending card', () => {
  const g = new Game();
  g.play('w', give(g, 'w', 'p'), 'e2', 'e3');
  assert.ok(g.pending, 'white move is pending');
  const card = give(g, 'b', 'p');
  assert.throws(() => g.play('b', card, 'h7', 'd4'), /Illegal move/);
  assert.ok(g.pending, 'still pending after a refused move');
  assert.strictEqual(g.log[0].status, 'pending', 'not marked accepted');
  assert.ok(g.hands.b.some((c) => c.id === card), 'black keeps the card it tried');
});

test('a reshuffle that leaves no card to draw does not crash a move', () => {
  const g = new Game();
  // Empty draw pile, and the reshuffle leaves nothing to draw.
  g.hands.b = [];
  g.decks.b.draw = [];
  g.decks.b.discard = [{ card: { id: 999001, type: 'p' }, entry: null }];
  g.reshuffle = () => { g.decks.b.draw = []; return { removed: [], added: [] }; };
  assert.doesNotThrow(() => g.fill('b', 5));
  assert.ok(g.hands.b.length < 5, 'hand stays short instead of crashing');
});

test('a side that accepts its last card still has a card to play', () => {
  const g = new Game();
  g.decks.w.draw = []; g.decks.w.discard = [];
  g.hands.w = [g.hands.w[0]]; g.lives.w = 1;
  g.play('w', g.hands.w[0].id, 'e2', 'e4');
  g.play('b', g.hands.b[0].id, 'e7', 'e5'); // accepts White's move; its card goes to discard
  assert.ok(g.hands.w.length >= 1, 'white has a card again');
  assert.doesNotThrow(() => g.play('w', g.hands.w[0].id, 'g1', 'f3'));
});

test('a short hand refills before the card pick when the deck has cards', () => {
  const g = new Game();
  const spare = { id: 999111, type: 'p' };
  g.hands.w = []; g.decks.w.draw = [spare]; g.decks.w.discard = [];
  assert.doesNotThrow(() => g.play('w', spare.id, 'e2', 'e4'));
});

test('a side on move with no cards and no deck left loses', () => {
  const g = new Game();
  g.hands.w = []; g.decks.w.draw = []; g.decks.w.discard = [];
  g.play('w', -1, 'e2', 'e4');
  assert.deepStrictEqual(g.result, { winner: 'b', reason: 'No cards left' });
});

console.log(`\n${passed} passed${failed ? `, ${failed} FAILED` : ''}`);
if (failed) process.exit(1);

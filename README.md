# Chess Deck

Two-player online chess where every move is played with a face-down card, and any card can be a lie.

## How to play

1. **Your deck.** Each player has their own 19-card deck: 8 pawns, 2 knights, 2 bishops, 2 rooks, 1 queen, 2 kings and 2 **wilds** that count as any piece. You hold 5 cards (White starts with 4 to offset the first move). When you lose a piece, its card leaves your deck at the next reshuffle (until then it can only be used to bluff).
2. **Turn.** Pick a card, then make any legal chess move. The card goes on the table face-down, then you draw back up to 5.
3. **Bluff.** The card does not have to match the piece you moved. Your opponent sees the move but not the card.
4. **Doubt.** Before replying, your opponent may doubt the card. You then **flip** it or **double**.
   - **Caught lying:** the move is undone, you lose the turn and 2 random cards.
   - **Honest card** (or a wild): the doubter loses 1 random card and the move stands.
5. **Double.** After a double, the doubter chooses:
   - **Call:** the card flips and the loser pays double: 4 cards for a liar, 2 for a wrong doubter.
   - **Back off:** the doubter loses 1 card, the move stands and the card stays secret.
   - **All in** (instead of doubling): the doubter calls or folds. Call: the card flips, a lie is undone, and the loser gives up one piece chosen by the winner (never the king). Fold: the doubter loses 2 cards, the move stands and the card stays secret.
6. **Count the claims.** Between two reshuffles each card can be played only once, so nobody can honestly make 3 knight moves or 2 queen moves in that time. The on-screen ledger counts each player's claims against their deck. Up to two claims over could be the wilds. Past that, a lie is certain. Tick **Hard mode** when you make a game to hide the ledger: players keep count themselves, and it is shown again when the game ends.
7. **Reshuffle.** When your draw pile runs out, your used cards are shuffled back in, still face-down, and the claim count starts over. A bluff nobody caught stays secret until the game is over. Your deck follows your army: cards of lost pieces leave it, a promoted piece gets its own card; kings and wilds stay.
8. **Out of check.** Bluff your way out of check and get caught, and your king falls: you lose.
9. **Clock (optional).** When you make a game, pick Bullet (1|0, 2|1), Blitz (3|0, 3|2, 5|0), Rapid (10|0, 15|10, 30|0) or no clock. Clocks start after White's first move. The player to move is on the clock, including while deciding whether to doubt. Once a card is doubted the clocks stop until it is settled: flipping, doubling, going all in, calling, folding and picking a piece are free. Your clock beeps at 20 seconds and ticks every second under 10. The increment is added after each card you play. Run out of time and you lose, unless your opponent has only a king, or a king plus one knight or bishop: then it is a draw. The server keeps the time.
10. **Everything else is chess:** checkmate, stalemate, castling, en passant, promotion, threefold repetition, the 50-move rule and insufficient material. There is no accept button: if you don't doubt a move, just play yours.

**Spectators.** Anyone else who opens the link watches. When you make a game, pick **Normal** (they see what a player sees, cards face-down) or **All cards** (they see both hands, the card on the table and every lie as it happens). All cards trusts the players: someone could open the link in a second browser to peek.

**Lives mode.** Pick Classic or Lives when you make a game. In Lives you start with 6 lives, and your hand size is your lives. A doubt flips the card at once: no double, no all in, no limit on doubts. Whoever was wrong (a caught liar, or a doubter of an honest card) loses a life: they pick a card to give up, it goes face-up, and their hand is one smaller for good. Lives never come back. At 0 lives you lose. A caught lie is still undone and the liar loses the turn, and a bluff out of check that gets caught still loses the game.

**Lobby.** No accounts: pick a guest name. Games made with "Show in the lobby" (on by default) appear in the Games list on the home page, where anyone can join the open seat or watch a live game. Untick it to play only by link.

**Look back.** During a game, press ← → (or click a move) to see earlier positions. Press → to the end or click the board to come back.

**Review.** When a game ends, step through every position with the arrow buttons or keys. Arrows and badges mark lies that got away (🤥), caught lies (??), honest cards that survived a doubt (!) and wild cards (★). Rematch from there.

Hands only shrink through penalties, and refill after you play, so a penalty bites on your next turn. A penalty never takes your last card.

## Run it

```
npm install
npm start
```

Open http://localhost:3000, click **Play a friend** and send the link. The server keeps both hands, so neither browser ever receives the other player's cards.

```
npm test
```

runs the rules checks in `test/game.test.js`.

## Layout

- `src/game.js`: rules (chess via [chess.js](https://github.com/jhlywa/chess.js), plus cards, doubts and endings)
- `src/server.js`: Express + WebSocket rooms, kept in memory
- `public/`: the client (plain HTML, CSS and JS, no build step)

## Deploy

Any Node host works. It listens on `PORT`. On Railway, connect the repo and generate a domain; `npm start` is picked up automatically. Games live in memory, so a redeploy ends games in progress.

## Credits

Piece art: the cburnett set by Colin M.L. Burnett, [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/), via lichess's chessground. Code: MIT.

Move and capture sounds: [Impact Sounds](https://kenney.nl/assets/impact-sounds) by Kenney, CC0 (public/sounds).

**Balance rules.** Each player holds 3 doubts (a right doubt comes back, and you win one back every 5 moves). An all in can take a piece worth no more than the piece that moved, and recharges after 10 of your moves.

Icons: [Lucide](https://lucide.dev), ISC (public/icons.js).

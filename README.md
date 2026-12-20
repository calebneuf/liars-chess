# Chess Deck

Two-player online chess where every move is played with a face-down card, and any card can be a lie.

## How to play

1. **Your deck.** Each player has their own 17-card deck: 8 pawns, 2 knights, 2 bishops, 2 rooks, 1 queen, 1 king and 1 **wild** that counts as any piece. You hold 5 cards (White starts with 4 to offset the first move). Losing a piece does not take its cards out of your deck: they become cards you can only bluff with.
2. **Turn.** Pick a card, then make any legal chess move. The card goes on the table face-down, then you draw back up to 5.
3. **Bluff.** The card does not have to match the piece you moved. Your opponent sees the move but not the card.
4. **Doubt.** Before replying, your opponent may doubt the card. You then **flip** it or **double**.
   - **Caught lying:** the move is undone, you lose the turn and 2 random cards.
   - **Honest card** (or the wild): the doubter loses 1 random card and the move stands.
5. **Double.** After a double, the doubter chooses:
   - **Call:** the card flips and the loser pays double: 4 cards for a liar, 2 for a wrong doubter.
   - **Back off:** the doubter loses 1 card, the move stands and the card stays secret.
6. **Count the claims.** Between two reshuffles each card can be played only once, so nobody can honestly make 3 knight moves or 2 queen moves in that time. The on-screen ledger counts each player's claims against their deck. One claim over could be the wild. Past that, a lie is certain. Tick **Hard mode** when you make a game to hide the ledger: players keep count themselves, and it is shown again when the game ends.
7. **Audit.** When your draw pile runs out, your discard pile is flipped face-up before it is reshuffled. Each bluff in it that nobody caught costs you 1 card (at most 3), and those cards show up in the move list.
8. **Out of check.** Bluff your way out of check and get caught, and your king falls: you lose.
9. **Clock (optional).** When you make a game, pick Bullet (1|0, 2|1), Blitz (3|0, 3|2, 5|0), Rapid (10|0, 15|10, 30|0) or no clock. Clocks start after White's first move. Whoever has to act is on the clock: the mover while deciding to double, the doubter while deciding to call. The increment is added after each card you play. Run out of time and you lose, unless your opponent has only a king, or a king plus one knight or bishop: then it is a draw. The server keeps the time.
10. **Everything else is chess:** checkmate, stalemate, castling, en passant, promotion, threefold repetition, the 50-move rule and insufficient material. A move only counts once it is accepted. Replying with your own move accepts it.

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

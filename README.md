# Order Cards

Two-player online chess where every move is played with a face-down card, and any card can be a lie.

## How to play

1. **Hands.** Each player holds 5 cards (White starts with 4 to offset the first move). A card is a pawn, knight, bishop, rook, queen or king. Cards are drawn in proportion to the pieces you still have on the board.
2. **Turn.** Pick a card, then make any legal chess move. The card goes on the table face-down, then you draw back up to 5.
3. **Bluff.** The card does not have to match the piece you moved. Your opponent sees the move but not the card.
4. **Doubt.** Before replying, your opponent may flip the card.
   - **Caught lying:** the move is undone, you lose the turn and 2 random cards.
   - **Honest card:** the doubter loses 1 random card and the move stands.
5. **Out of check.** Bluff your way out of check and get caught, and your king falls: you lose.
6. **Clock (optional).** When you make a game, pick Bullet (1|0, 2|1), Blitz (3|0, 3|2, 5|0), Rapid (10|0, 15|10, 30|0) or no clock. Clocks start after White's first move. The player to move is on the clock, which includes deciding whether to doubt. The increment is added after each card you play. Run out of time and you lose, unless your opponent has only a king, or a king plus one knight or bishop: then it is a draw. The server keeps the time.
7. **Everything else is chess:** checkmate, stalemate, castling, en passant, promotion, threefold repetition, the 50-move rule and insufficient material. A move only counts once it is accepted. Replying with your own move accepts it.

Hands are only shrunk by penalties, and refill after you play, so a penalty bites on your next turn.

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

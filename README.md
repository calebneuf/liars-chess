# Liar's Chess

Two-player online chess where every move is played with a face-down card, and any card can be a lie.
Get caught lying, or doubt an honest card, and you lose a life.

Play it at https://chess.theneufies.com.

## How to play

1. **Lives.** You start with 6 lives, and your hand size is your lives: 6 cards (White starts with 5 to offset the first move). Your hand never drops below 3 cards, even at fewer lives.
2. **Your deck.** Each player has their own 19-card deck: 8 pawns, 2 knights, 2 bishops, 2 rooks, 1 queen, 2 kings and 2 **wilds** that count as any piece.
3. **Turn.** Pick a card, then make any legal chess move. The card goes on the table face-down, then you draw back up to your hand size.
4. **Bluff.** The card does not have to match the piece you moved. Your opponent sees the move but not the card.
5. **Doubt.** Before replying, your opponent may doubt the card, as often as they like. It flips at once. If they just play their move instead, the card is accepted.
6. **Lose a life.** Whoever was wrong loses a life:
   - **Caught lying:** the move is undone and you lose the turn.
   - **Doubted an honest card** (or a wild): the move stands.

   The loser clicks a card in their hand to give it up. It goes face-up for everyone to see, and their hand is one card smaller for good. Lives never come back.
7. **Out of lives** means you lose. So does getting caught bluffing your way out of check: your king falls.
8. **No cards left:** if it's your turn, your hand is empty and the deck has nothing to draw, you lose.
8. **Count the claims.** Between two reshuffles each card can be played only once, so nobody can honestly make 3 knight moves or 2 queen moves in that time. The on-screen ledger counts each player's claims against their deck. Up to two claims over could be the wilds. Past that, a lie is certain. Tick **Hard mode** when you make a game to hide the ledger: players keep count themselves, and it is shown again when the game ends.
9. **Reshuffle.** When your draw pile runs out, your used cards are shuffled back in, still face-down, and the claim count starts over. A bluff nobody caught stays secret until the game is over. Your deck follows your army: cards of lost pieces leave it, a promoted piece gets its own card; kings and wilds stay.
10. **Clock (optional).** When you make a game, pick Bullet (1|0, 2|1), Blitz (3|0, 3|2, 5|0), Rapid (10|0, 15|10, 30|0) or no clock. Clocks start after White's first move. The player to move is on the clock, including while deciding whether to doubt. Picking a card to give up is free. Your clock beeps at 20 seconds and ticks every second under 10. The increment is added after each card you play. Run out of time and you lose, unless your opponent has only a king, or a king plus one knight or bishop: then it is a draw. The server keeps the time.
11. **Everything else is chess:** checkmate, stalemate, castling, en passant, promotion, threefold repetition, the 50-move rule and insufficient material.

**Spectators.** Anyone else who opens the link watches. When you make a game, pick **Normal** (they see what a player sees, cards face-down) or **All cards** (they see both hands, the card on the table and every lie as it happens). All cards trusts the players: someone could open the link in a second browser to peek.

**Lobby.** No accounts: pick a guest name. Games made with "Show in the lobby" (on by default) appear in the Games list on the home page, where anyone can join the open seat or watch a live game. Untick it to play only by link.

**Look back.** During a game, press ← → (or click a move) to see earlier positions. Press → to the end or click the board to come back.

**Review.** When a game ends, step through every position with the arrow buttons or keys. Arrows and badges mark lies that got away (🤥), caught lies (??), honest cards that survived a doubt (!) and wild cards (★). Rematch from there.

## Run it

```
npm install
npm start
```

Open http://localhost:3000, create a game and send the link. The server keeps both hands, so neither browser ever receives the other player's cards.

```
npm test
```

runs the rules checks in `test/game.test.js`.

## Layout

- `src/game.js`: rules (chess via [chess.js](https://github.com/jhlywa/chess.js), plus cards, doubts, lives and endings)
- `src/server.js`: Express + WebSocket rooms, saved to `DATA_DIR` so games survive a restart
- `public/`: the client (plain HTML, CSS and JS, no build step)

## Deploy

Any Node host works. It listens on `PORT` and saves games to `DATA_DIR`.

With Docker:

```
docker build -t liars-chess .
docker run -d --name liars-chess -p 8792:3000 -v /path/to/data:/data \
  -e TRUST_CF=1 --cpus 1 --memory 256m --restart unless-stopped liars-chess
```

**Ads** are off by default. Set `ADSENSE_CLIENT` to your AdSense publisher id (`ca-pub-…`), and optionally `ADSENSE_SLOT_SIDE` / `ADSENSE_SLOT_INLINE` to ad unit ids. The server then serves `/ads.txt`, and the home page shows two side rails on wide screens or one unit above the games list. Ads never show during a game.

Set `TRUST_CF=1` only behind Cloudflare (a tunnel or the orange cloud), so limits use the visitor's real address.

**Limits** (environment variables, defaults in brackets): `MAX_ROOMS` games kept at once (300; the oldest idle game is dropped to make room), `MAX_SAVE_MB` size of the save file (5; oldest idle games are dropped past it), `MAX_NEW_PER_IP` new games per address per 10 minutes (10), `MAX_SOCKETS_PER_IP` (12) and `MAX_SOCKETS` (600) open connections. Each connection may also send at most a burst of 20 messages, refilling at 4 a second, each under 2 KB; past that it is closed.

## Credits

Piece art: the cburnett set by Colin M.L. Burnett, [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/), via lichess's chessground. Code: MIT.

Move and capture sounds: [Impact Sounds](https://kenney.nl/assets/impact-sounds) by Kenney, CC0 (public/sounds).

Icons: [Lucide](https://lucide.dev), ISC (public/icons.js).

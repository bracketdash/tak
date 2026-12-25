# Tak Trainer

1. Go here: https://bracketdash.github.io/tak/
2. Pick the board: 4 × 4, 5 × 5 or 6 × 6. That starts a new game, and undo brings the old one back.
3. See the best move: a faint ringed piece to put down, or a ringed stack to move, with numbers on the squares for how many pieces to leave on each.
4. To put a piece down, choose Flat, Wall or Capstone and tap an empty square. To move a stack, tap it to lift it (tap it again to lift fewer), then tap a square beside it to leave a piece there. Tap that square again to leave one more, or the next one to go on.
5. The big piece on a square is the one on top, and the strips beside it are what's underneath, from the bottom up. The last move is in yellow. Pieces land and stacks slide; the arrow at the top right switches between normal and fast. (If your device is set to reduce motion, they just change places.)
6. To match a game already in progress, tap Edit board, pick a piece and tap squares to add it on top, or ✕ to take the top piece off. Then tap Done. Switch whose turn it is at any time and undo moves (on a phone, with the arrow beside whose turn it is).
7. Or play against MinnieMax: the control bar has a row for each player, P1 (white) and P2 (black). Choose Low, Mid or High in one row and MinnieMax plays that side by itself, thinking that hard; Manual, the default, is you. The best move always shows on your turns (*Highlight best move*, under the rows, stays on): this is for finding good moves, not a replacement for the real game. Choose an effort in both rows to watch MinnieMax play itself.

## How it works

The suggestions come from [MinnieMax](https://github.com/bracketdash/minnie-max), which assumes both players play their best. It gets about 1 second to think over a suggestion; when it plays a side, Low, Mid or High gives it about half a second, 1 second or 4.6 seconds.

There can be over a hundred moves in a turn, so MinnieMax tries each one, ranks the boards they make, and looks further into the best 14. That lets it see about four turns ahead. Since it skips the rest, it says a side *should* win unless it can win with this very move.

Where it stops looking, it counts each side's flats on top, how many more flats would finish a road, and the pieces under its stacks, with a little for being near the middle.

A few things to know:

- The pieces are the usual ones: 15 stones each on 4 × 4, 21 and a capstone on 5 × 5, and 30 and a capstone on 6 × 6.
- If nobody makes a road, it's the most flats on top, with no bonus for going second. Some players give Black a few points for that.
- The same position three times is a draw.

## Built with

[MinnieMax](https://bracketdash.github.io/minnie-max/) does the thinking and draws the control bar, and [Playset](https://bracketdash.github.io/playset/) draws the page: its stylesheet, the help window and the light / dark / system switch. All of it loads from jsDelivr, so the folder is just the page, `app.js` (the page's code), `tak.js` (the rules and scoring) and `styles.css`. Open `index.html` straight from disk, or see it live.

Tests: `npm install`, then `npm test`. `tests/tak.test.js` counts every possible game a few turns long on each board and checks the totals against the ones other Tak programs publish. It also checks how stacks move, roads, flat wins, saves and boards set by hand. It plays random games to check roads against a plain walk over the board, and that MinnieMax is always shown a win, and checks its search against a plain one. `tests/page.test.js` checks that `index.html` asks for the newest copy of each file. Run `npm run stamp` after changing one, so nobody's browser mixes the new page with an old file it had saved.

/* Tak rules and scoring for MinnieMax, shared by the page and the tests.
 *
 * A state is { n, b, r, w }:
 *   n  squares along a side: 4, 5 or 6
 *   b  the squares, row by row from the top. Each is a string of pieces from the bottom up: "w" and "b"
 *      are flat stones, "W" and "B" walls, "C" (white) and "D" (black) capstones. Only the top one can
 *      be a wall or a capstone.
 *   r  pieces still in hand: white's stones and capstones, then black's
 *   w  "" while the game is on, "w" or "b" for who has won, "d" for a draw
 * Player 1 is white and moves first.
 *
 * A move is one of:
 *   { at, put }         a new piece on an empty square: "f" flat, "s" standing (a wall), "c" capstone
 *   { at, way, drops }  move a stack: way 0 up, 1 right, 2 down, 3 left, and how many pieces are left
 *                       on each square in turn, from the bottom of what was lifted
 */
(function (root) {
  "use strict";

  const WIN = 100000;
  const STONES = { 4: [15, 0], 5: [21, 1], 6: [30, 1] };
  const SIZES = [4, 5, 6];

  const other = (player) => (player === 1 ? 2 : 1);
  const symbolOf = (player) => (player === 1 ? "w" : "b");
  const OWNER = { w: 1, W: 1, C: 1, b: 2, B: 2, D: 2 };
  const KIND = { w: "f", b: "f", W: "s", B: "s", C: "c", D: "c" };
  const PIECE = { 1: { f: "w", s: "W", c: "C" }, 2: { f: "b", s: "B", c: "D" } };
  const FLAT = { W: "w", B: "b", C: "w", D: "b" };
  const ownerOf = (piece) => OWNER[piece] || 0;
  const kindOf = (piece) => KIND[piece];
  const topOf = (stack) => stack[stack.length - 1];
  const sum = (list) => list.reduce((a, b) => a + b, 0);

  const initialState = (n = 5) => ({ n, b: new Array(n * n).fill(""), r: [...STONES[n], ...STONES[n]], w: "" });
  const isOver = (state) => state.w !== "";

  /** How many pieces have been put down. For the first two turns, each player puts down one of the other's. */
  const played = (state) => 2 * sum(STONES[state.n]) - sum(state.r);
  const isOpening = (state) => played(state) < 2;
  /** Whose piece a player puts down this turn. */
  const colorToPut = (state, player) => (isOpening(state) ? other(player) : player);

  /** The square next to one, or -1 off the board. */
  function step(n, at, way) {
    if (way === 0) return at >= n ? at - n : -1;
    if (way === 2) return at < n * (n - 1) ? at + n : -1;
    if (way === 1) return at % n < n - 1 ? at + 1 : -1;
    return at % n > 0 ? at - 1 : -1;
  }

  /* ---------- roads ---------- */

  /* A side's road is kept as a number for each row, with a bit for each column. */
  const STANDING = { W: true, B: true };

  function rowsOf(state, player) {
    const { n, b } = state, out = new Array(n).fill(0);
    for (let i = 0; i < b.length; i++) {
      const top = b[i] && topOf(b[i]);
      if (top && OWNER[top] === player && !STANDING[top]) out[(i / n) | 0] |= 1 << i % n;
    }
    return out;
  }

  /** Spread `from` as far as it goes along `road`, in place. */
  function flood(from, road, n) {
    for (let again = true; again;) {
      again = false;
      for (let r = 0; r < n; r++) {
        let x = (from[r] | (from[r] << 1) | (from[r] >> 1) | (r ? from[r - 1] : 0) | (r < n - 1 ? from[r + 1] : 0)) & road[r];
        for (let y = -1; y !== x;) { y = x; x |= ((x << 1) | (x >> 1)) & road[r]; }
        if (x & ~from[r]) { from[r] |= x; again = true; }
      }
    }
    return from;
  }

  const LEFT = 1;
  /** Does a side have a road from one edge to the one across? */
  function hasRoad(road, n) {
    if (road.every((r) => r)) {
      const f = new Array(n).fill(0);
      f[0] = road[0];
      if (flood(f, road, n)[n - 1]) return true;
    }
    let all = 0;
    for (const r of road) all |= r;
    if (all !== (1 << n) - 1) return false;
    const f = flood(road.map((r) => r & LEFT), road, n), right = 1 << (n - 1);
    return f.some((r) => r & right);
  }

  /** How many flats on empty squares would finish a road down (or across, with `across`). `far` when it's blocked. */
  function toGo(road, open, n, across, far) {
    const right = 1 << (n - 1), both = road.map((r, i) => r | open[i]);
    let f = new Array(n).fill(0);
    const done = across ? () => f.some((r) => r & right) : () => f[n - 1] !== 0;
    if (across) f = road.map((r) => r & LEFT); else f[0] = road[0];
    flood(f, road, n);
    for (let k = 0; k < far; k++) {
      if (done()) return k;
      // One more square: anything next to what's been reached (or on the first edge), then along the road from there.
      const g = f.slice();
      for (let r = 0; r < n; r++) g[r] |= (((f[r] << 1) | (f[r] >> 1) | (r ? f[r - 1] : 0) | (r < n - 1 ? f[r + 1] : 0)) | (across ? LEFT : 0)) & both[r];
      if (!across) g[0] |= both[0];
      f = flood(g, road, n);
    }
    return far;
  }

  /* ---------- moves ---------- */

  // Every way to leave some pieces on each of a few squares, by how many there are: SPLITS[5] has [5], [1, 4], [2, 3]…
  const SPLITS = [[]];
  for (let k = 1; k <= 6; k++) {
    SPLITS[k] = [[k]];
    for (let first = 1; first < k; first++) for (const rest of SPLITS[k - first]) SPLITS[k].push([first, ...rest]);
  }

  /** The ways to move the stack on a square. */
  function slides(state, at, out = []) {
    const { n, b } = state, stack = b[at], cap = kindOf(topOf(stack)) === "c";
    for (let way = 0; way < 4; way++) {
      // How far it can go: up to a wall or a capstone, or onto a wall when a capstone arrives alone.
      let room = 0, wall = false;
      for (let s = step(n, at, way); s >= 0 && room < n; s = step(n, s, way)) {
        const top = b[s] && topOf(b[s]);
        if (top && KIND[top] !== "f") { wall = cap && KIND[top] === "s"; break; }
        room++;
      }
      for (let lift = 1; lift <= Math.min(n, stack.length); lift++) {
        for (const drops of SPLITS[lift]) {
          if (drops.length <= room || (wall && drops.length === room + 1 && drops[room] === 1)) out.push({ at, way, drops });
        }
      }
    }
    return out;
  }

  /** Every legal move. */
  function allMoves(state, player) {
    if (state.w) return [];
    const out = [], { b, r } = state;
    if (isOpening(state)) {
      b.forEach((stack, at) => { if (!stack) out.push({ at, put: "f" }); });
      return out;
    }
    const hand = 2 * player - 2;
    for (let at = 0; at < b.length; at++) {
      if (!b[at]) {
        if (r[hand]) out.push({ at, put: "f" }, { at, put: "s" });
        if (r[hand + 1]) out.push({ at, put: "c" });
      } else if (OWNER[topOf(b[at])] === player) slides(state, at, out);
    }
    return out;
  }

  const sameMove = (a, b) => !!a && !!b && a.at === b.at && a.put === b.put && a.way === b.way && String(a.drops) === String(b.drops);
  const isLegal = (state, player, move) => !!move && allMoves(state, player).some((m) => sameMove(m, move));

  /** The squares a stack is spread over, in order. */
  function squaresOf(n, move) {
    const out = [];
    for (let s = move.at, k = 0; k < move.drops.length; k++) out.push((s = step(n, s, move.way)));
    return out;
  }

  /** The board and hands after a move, before looking at who has won. */
  function after(state, player, move) {
    const b = state.b.slice();
    let { r } = state;
    if (move.put) {
      const who = colorToPut(state, player);
      b[move.at] = PIECE[who][move.put];
      r = r.slice();
      r[2 * who - 2 + (move.put === "c" ? 1 : 0)]--;
    } else {
      const lift = sum(move.drops);
      let hand = b[move.at].slice(-lift);
      b[move.at] = b[move.at].slice(0, -lift);
      for (let s = move.at, k = 0; k < move.drops.length; k++) {
        s = step(state.n, s, move.way);
        const under = b[s], top = under && topOf(under);
        b[s] = (top && STANDING[top] ? under.slice(0, -1) + FLAT[top] : under) + hand.slice(0, move.drops[k]);
        hand = hand.slice(move.drops[k]);
      }
    }
    return { n: state.n, b, r, w: "" };
  }

  /** Flat stones on top, which count when nobody makes a road: [white, black]. */
  function flatsOf(state) {
    const out = [0, 0];
    for (const stack of state.b) if (stack) { const top = topOf(stack); if (top === "w") out[0]++; else if (top === "b") out[1]++; }
    return out;
  }

  /** Who has won, just after `player` moved. */
  function winnerOf(state, player) {
    if (hasRoad(rowsOf(state, player), state.n)) return symbolOf(player); // with a road for both, it's whoever moved
    if (hasRoad(rowsOf(state, other(player)), state.n)) return symbolOf(other(player));
    const { r } = state;
    if (r[0] + r[1] > 0 && r[2] + r[3] > 0 && state.b.includes("")) return "";
    const [white, black] = flatsOf(state);
    return white > black ? "w" : black > white ? "b" : "d";
  }

  function getNextState(state, player, move) {
    const next = after(state, player, move);
    next.w = winnerOf(next, player);
    return { state: next, player: other(player) };
  }

  /* ---------- scoring for MinnieMax ---------- */

  // What things are worth. Found by playing thousands of games.
  const WEIGHTS = { flat: 10, cap: 8, wall: 3, near: [0, 60, 28, 12, 5, 1, 0], second: 0.4, own: 3, theirs: 1.5, middle: 1, wide: 14 };

  /** What a side has: flats, how close its roads are, and stacks to spread. */
  function worth(state, player) {
    const W = WEIGHTS, { n, b } = state, road = new Array(n).fill(0), open = new Array(n).fill(0);
    let v = 0;
    for (let i = 0; i < b.length; i++) {
      const stack = b[i], r = (i / n) | 0, c = i % n;
      if (!stack) { open[r] |= 1 << c; continue; }
      const top = topOf(stack);
      if (OWNER[top] !== player) continue;
      const kind = KIND[top];
      if (kind !== "s") road[r] |= 1 << c;
      v += kind === "f" ? W.flat : kind === "c" ? W.cap : W.wall;
      v += W.middle * (Math.min(r, n - 1 - r) + Math.min(c, n - 1 - c));
      for (let k = Math.max(0, stack.length - 1 - n); k < stack.length - 1; k++) v += OWNER[stack[k]] === player ? W.own : W.theirs;
    }
    const down = toGo(road, open, n, false, n), across = toGo(road, open, n, true, n);
    return v + W.near[Math.min(down, across)] + W.second * W.near[Math.max(down, across)];
  }

  /** MinnieMax's scorer: what the position is worth to `player`. */
  function getStateScore(state, player, movesRemaining = 0) {
    if (state.w) return state.w === symbolOf(player) ? WIN + movesRemaining : 0;
    return worth(state, player);
  }

  /**
   * The moves MinnieMax looks at: the most promising, the best first, which helps it see further. Each is
   * ranked by the board it makes. When one of them wins, it is all there is to look at.
   */
  function getMoves(state, player) {
    const them = other(player), all = allMoves(state, player);
    if (isOpening(state)) return all;
    const list = all.map((move) => {
      const next = getNextState(state, player, move).state;
      return { move, next, rank: getStateScore(next, player) - getStateScore(next, them) };
    }).sort((a, b) => b.rank - a.rank);
    if (list.length && list[0].rank >= WIN) return [list[0].move];
    return list.slice(0, WEIGHTS.wide).map(({ move }) => move);
  }

  const outcome = (score) => (score >= WIN / 2 ? "win" : score <= -WIN / 2 ? "lose" : "even");
  const keyOf = (state) => `${state.b.join()}|${state.r.join()}`;

  /** The move that led to the last step of a game, or null: a new game, an edited board, or the turn handed over. */
  function lastMove(history) {
    const [before, now] = history.length > 1 ? history.slice(-2) : [];
    if (!before || before.state.w || before.state.n !== now.state.n || before.player === now.player) return null;
    const key = keyOf(now.state);
    return allMoves(before.state, before.player).find((m) => keyOf(after(before.state, before.player, m)) === key) || null;
  }

  /* ---------- boards set up by hand, and saved games ---------- */

  /** The pieces left in hand for a board. Below 0 when it has more than there are. */
  function handsFor(n, b) {
    const r = [...STONES[n], ...STONES[n]];
    for (const stack of b) for (const piece of stack) r[2 * OWNER[piece] - 2 + (KIND[piece] === "c" ? 1 : 0)]--;
    return r;
  }

  const isStack = (stack) => typeof stack === "string" && /^([wb]*[wbWBCD])?$/.test(stack);

  function isValid(state) {
    return !!state && SIZES.includes(state.n) && Array.isArray(state.b) && state.b.length === state.n ** 2 && state.b.every(isStack)
      && ["", "w", "b", "d"].includes(state.w) && String(state.r) === String(handsFor(state.n, state.b)) && state.r.every((k) => k >= 0);
  }

  /** What's wrong with a board set up by hand: "" when nothing is, or { why, player }. */
  function problemWith(state) {
    const r = handsFor(state.n, state.b), k = r.findIndex((x) => x < 0);
    if (k >= 0) return { why: k % 2 ? "caps" : "stones", player: k < 2 ? 1 : 2 };
    const w = winnerOf({ ...state, r }, 1);
    return w ? { why: "over" } : "";
  }

  const stateFor = (n, b) => ({ n, b: b.slice(), r: handsFor(n, b), w: "" });

  const api = {
    WIN, STONES, SIZES, WEIGHTS, other, symbolOf, ownerOf, kindOf, topOf, PIECE, initialState, isOver, isOpening, colorToPut, step, rowsOf, hasRoad, toGo, slides, allMoves, isLegal, sameMove,
    squaresOf, after, flatsOf, winnerOf, getNextState, worth, getStateScore, getMoves, outcome, keyOf, lastMove, handsFor, isValid, problemWith, stateFor,
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Tak = api;
})(typeof globalThis !== "undefined" ? globalThis : this);

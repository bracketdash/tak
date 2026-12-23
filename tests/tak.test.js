"use strict";
/* Node tests for tak.js, the Tak rules: npm test. The count of every possible game a few turns long is checked
   against the totals other Tak programs publish. */
const T = require("../tak.js");
const { check, eq, section, done } = require("./check.js").suite();

const seeded = (s) => () => ((s = (Math.imul(s, 1664525) + 1013904223) | 0) >>> 0) / 4294967296;
const pick = (list, rng) => list[Math.floor(rng() * list.length)];
/** A board from its rows, with stacks split by spaces and "." for empty. */
const board = (...rows) => T.stateFor(rows.length, rows.flatMap((row) => row.split(" ").map((x) => (x === "." ? "" : x))));

section("Counting every game", () => {
  const count = (state, player, depth) => {
    const moves = T.allMoves(state, player);
    return depth === 1 ? moves.length : moves.reduce((n, m) => { const next = T.getNextState(state, player, m); return n + count(next.state, next.player, depth - 1); }, 0);
  };
  for (const [n, want] of [[4, [16, 240, 7440, 216464]], [5, [25, 600, 43320]], [6, [36, 1260, 132720]]]) {
    eq(`${n} by ${n}`, want.map((_, k) => count(T.initialState(n), 1, k + 1)), want);
  }
});

section("Putting pieces down", () => {
  const one = T.getNextState(T.initialState(5), 1, { at: 12, put: "f" });
  eq("the first is the other player's", [one.state.b[12], one.state.r, one.player], ["b", [21, 1, 20, 1], 2]);
  check("and must be flat", T.allMoves(one.state, 2).every((m) => m.put === "f"));
  const two = T.getNextState(one.state, 2, { at: 0, put: "f" });
  eq("then your own, of any kind", T.allMoves(two.state, 1).filter((m) => m.at === 1).map((m) => m.put), ["f", "s", "c"]);
});

section("Moving stacks", () => {
  const goes = (state, at) => T.slides(state, at).map((m) => `${"urdl"[m.way]}${m.drops.join("")}`).sort();
  eq("one piece, one square", goes(board(". . . .", ". w . .", ". . . .", ". . . ."), 5), ["d1", "l1", "r1", "u1"]);
  eq("two can spread", goes(board("bw . . .", ". . . .", ". . . .", ". . . ."), 0), ["d1", "d11", "d2", "r1", "r11", "r2"]);
  eq("walls and capstones stop it", goes(board(". . B . .", ". . . . .", "B . w D .", ". . . . .", ". . w . ."), 12), ["d1", "l1", "u1"]);
  const lone = board(". . . . .", ". . . . .", "wbC . B . .", ". . . . .", ". . . . .");
  eq("a capstone alone flattens a wall", goes(lone, 10).filter((x) => x[0] === "r"), ["r1", "r11", "r2", "r21", "r3"]);
  eq("and the wall is a flat under it", T.getNextState(lone, 1, { at: 10, way: 1, drops: [2, 1] }).state.b.slice(10, 13), ["", "wb", "bC"]);
  eq("no more than the board is wide", Math.max(...T.slides(board("wbwbwbw . . .", ". . . .", ". . . .", ". . . ."), 0).map((m) => m.drops.reduce((a, b) => a + b))), 4);
});

section("Winning", () => {
  const near = board("w w w . .", ". . . . .", "b b b b .", ". . . . .", ". . . . .");
  eq("a road of four isn't one", T.winnerOf(near, 1), "");
  const last = T.getNextState(near, 2, { at: 14, put: "f" }).state;
  eq("a fifth wins", last.w, "b");
  eq("but a wall doesn't", T.getNextState(near, 2, { at: 14, put: "s" }).state.w, "");
  eq("a capstone does", T.getNextState(near, 2, { at: 14, put: "c" }).state.w, "b");
  eq("a road can turn", T.winnerOf(board("w w . .", ". w . .", ". w w .", ". . w ."), 1), "w");
  eq("not at a corner", T.winnerOf(board("w . . .", ". w . .", ". w . .", ". w . ."), 1), "");
  const both = board("w w w w w", "b b b b .", ". . . . b", ". . . . .", ". . . . .");
  eq("a road for both goes to whoever moved", [T.winnerOf(T.stateFor(5, both.b.map((x, i) => (i === 9 ? "b" : x))), 2), T.winnerOf(T.stateFor(5, both.b.map((x, i) => (i === 9 ? "b" : x))), 1)], ["b", "w"]);
  eq("a full board goes to the most flats", T.winnerOf(board("w b w b", "b w b w", "W b w B", "w b w b"), 1), "d");
  eq("walls don't count", T.winnerOf(board("w b w b", "b w b w", "w b w B", "w b w b"), 1), "w");
});

section("Random games", () => {
  const rng = seeded(8), bad = { valid: 0, last: 0, road: 0, shown: 0, far: 0 };
  let steps = 0, wins = 0, missed = 0;
  /** Is there a road? By walking from every square of an edge. */
  const walk = (state, player) => {
    const { n, b } = state, mine = (i) => b[i] && T.ownerOf(T.topOf(b[i])) === player && T.kindOf(T.topOf(b[i])) !== "s";
    return [(i) => [i < n, i >= n * (n - 1)], (i) => [i % n === 0, i % n === n - 1]].some((edge) => {
      const seen = new Set(b.map((_, i) => i).filter((i) => mine(i) && edge(i)[0]));
      for (const i of seen) for (let way = 0; way < 4; way++) { const j = T.step(n, i, way); if (j >= 0 && mine(j)) seen.add(j); }
      return [...seen].some((i) => edge(i)[1]);
    });
  };
  for (let g = 0; g < 45; g++) {
    let state = T.initialState(4 + (g % 3)), player = 1;
    for (let k = 0; k < 90 && !state.w; k++) {
      const all = T.allMoves(state, player), shown = T.getMoves(state, player);
      if (!shown.length || shown.some((m) => !all.some((x) => T.sameMove(x, m)))) bad.shown++;
      const wins1 = all.some((m) => T.getNextState(state, player, m).state.w === T.symbolOf(player));
      if (wins1) { wins++; if (T.getNextState(state, player, shown[0]).state.w !== T.symbolOf(player)) missed++; }
      const move = pick(rng() < 0.5 ? shown.slice(0, 8) : all, rng), before = { state, player }, now = T.getNextState(state, player, move);
      const last = T.lastMove([before, now]);
      if (!last || T.keyOf(T.after(state, player, last)) !== T.keyOf(now.state)) bad.last++;
      ({ state, player } = now);
      steps++;
      if (!T.isValid(JSON.parse(JSON.stringify(state)))) bad.valid++;
      for (const p of [1, 2]) if (walk(state, p) !== T.hasRoad(T.rowsOf(state, p), state.n)) bad.road++;
      if (!state.w) for (const p of [1, 2]) {
        // One flat from a road, by its own count, is what trying every square says.
        const { n, b } = state, open = Array.from({ length: n }, (_, r) => b.slice(r * n, r * n + n).reduce((m, x, c) => (x ? m : m | (1 << c)), 0)), road = T.rowsOf(state, p);
        const one = Math.min(T.toGo(road, open, n, false, n), T.toGo(road, open, n, true, n)) <= 1;
        const tried = b.some((x, i) => !x && walk({ n, b: b.map((y, j) => (j === i ? (p === 1 ? "w" : "b") : y)) }, p));
        if (one !== tried) bad.far++;
      }
    }
  }
  check(`played enough (${steps} turns, ${wins} chances to win)`, steps > 1200 && wins > 60);
  eq("roads, saves and last moves are right", bad, { valid: 0, last: 0, road: 0, shown: 0, far: 0 });
  eq("MinnieMax is always shown a win", missed, 0);
});

section("Boards set by hand, and saves", () => {
  eq("nonsense isn't valid", [null, {}, { ...T.initialState(5), n: 7 }, { ...T.initialState(5), b: ["w"] }, { ...T.initialState(5), r: [1, 1, 1, 1] }].map(T.isValid), Array(5).fill(false));
  check("nothing goes on a wall", !T.isValid(board("Ww . . .", ". . . .", ". . . .", ". . . .")));
  eq("too many capstones", T.problemWith(board("C C . . .", ". . . . .", ". . . . .", ". . . . .", ". . . . .")), { why: "caps", player: 1 });
  eq("a game that's over", T.problemWith(board("w w w w", ". . . .", ". . . .", ". . . .")), { why: "over" });
});

/* ---------- MinnieMax on its own: the app's search, with no page ---------- */
const MinnieMax = require("minnie-max");
const timer = global.setTimeout;
global.setTimeout = (fn, ms, ...args) => (ms ? timer(fn, ms, ...args) : setImmediate(fn, ...args));
const search = (state, player, movesAhead) =>
  new MinnieMax({
    getMoves: (a) => T.getMoves(a.state, a.player),
    getNextState: (a) => T.getNextState(a.state, a.player, a.move),
    getStateScore: (a) => T.getStateScore(a.state, a.player, a.movesRemaining),
    isGameOver: (a) => T.isOver(a.state),
    getStateKey: (a) => T.keyOf(a.state) + a.player,
    maxMovesAhead: movesAhead, efforts: { medium: Infinity },
  }).getScoredMoves(state, player);

/** The value of a position, trying everything it's shown. */
function plain(state, player, me, depth) {
  if (T.isOver(state) || depth === 0) return T.getStateScore(state, me, depth) - T.getStateScore(state, T.other(me), depth);
  const values = T.getMoves(state, player).map((m) => T.getNextState(state, player, m)).map((s) => plain(s.state, s.player, me, depth - 1));
  return player === me ? Math.max(...values) : Math.min(...values);
}

section("MinnieMax", async () => {
  const rng = seeded(4);
  let wrong = 0, tried = 0;
  for (let g = 0; g < 18; g++) {
    let state = T.initialState(4 + (g % 2)), player = 1;
    for (let k = 0; k < 4 + g && !state.w; k++) ({ state, player } = T.getNextState(state, player, pick(T.getMoves(state, player), rng)));
    if (state.w) continue;
    tried++;
    const mine = (await search(state, player, 2))[0].score, real = plain(state, player, player, 2);
    if (T.outcome(real) === "even" ? Math.abs(mine - real) > 1e-6 : T.outcome(mine) !== T.outcome(real)) wrong++;
  }
  eq(`scores ${tried} boards as a plain search does`, wrong, 0);
}).then(() => done());

const T = window.Tak;
const STORAGE_KEY = "tak";
const COLORS = { 1: "White", 2: "Black" };
const KINDS = { f: "Flat", s: "Wall", c: "Capstone" };
const WAYS = ["up", "right", "down", "left"];

const $ = (id) => document.getElementById(id);
const boardEl = $("board"), statusEl = $("status"), hintEl = $("hint"), leftEl = $("left"), sizeEl = $("size");
const kindsEl = $("kinds"), paletteEl = $("palette"), liftedEl = $("lifted"), dropEl = $("drop-rest"), backEl = $("put-back");
const undoEl = document.getElementById("undo"), turnEl = $("switch-turn"), editEl = $("edit"), clearEl = $("clear");

let scores = null;   // every move with its score, best first, for the board shown
let kind = "f";      // the kind of piece a tap puts down
let lift = null;     // the stack being moved: { at, count, way, drops }, with `drops` the pieces left so far
let brush = "w";     // the piece a tap adds while editing, or "" to take the top one off
let cells = [];

/* ---------- the position ---------- */

const current = (minnie) => {
  const { state, player } = minnie.getState();
  return { state, player: player === 2 ? 2 : 1 };
};

/** What's on the page: the game, or the board being edited. */
const shown = (minnie) => (minnie.editing ? { state: T.stateFor(minnie.editing.state.n, minnie.editing.state.b), player: minnie.editing.player } : current(minnie));

/** Is the board being edited still the way it was? Then Done just goes back to the game, even one that's over. */
const asItWas = (minnie) => JSON.stringify(minnie.editing.state) === JSON.stringify(current(minnie).state);
/** Is this one of the steps already played? MinnieMax asks for its moves to count how often a position has come up, so it needs all of them. */
const isPast = (minnie, state) => minnie.history.some((step, i) => step.state === state && i < minnie.history.length - 1);

const nameOf = (i, n) => `${"abcdef"[i % n]}${n - Math.floor(i / n)}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const sum = (list) => list.reduce((a, b) => a + b, 0);
const colorOf = (piece) => (T.ownerOf(piece) === 1 ? "white" : "black");
const pieceName = (piece) => `${colorOf(piece)} ${KINDS[T.kindOf(piece)].toLowerCase()}`;

/** New Game starts on the board that's being played. */
function matchVariant(minnie) {
  const { n } = current(minnie).state;
  if (minnie.initialState.n !== n) minnie.initialState = T.initialState(n);
}

/* ---------- moving a stack, a square at a time ---------- */

/** The moves that go on from what's been done with the lifted stack so far. */
function goingOn(state) {
  if (!lift) return [];
  const { at, count, way, drops } = lift;
  return T.slides(state, at).filter((m) => sum(m.drops) === count && (way < 0 || (m.way === way && m.drops.length >= drops.length
    && drops.every((d, k) => (k < drops.length - 1 ? m.drops[k] === d : m.drops[k] >= d)))));
}
const here = (n) => (lift.drops.length ? T.squaresOf(n, lift)[lift.drops.length - 1] : lift.at);

/** The board with the lifted pieces as far as they've got: the rest are still in hand. */
function halfway(state) {
  if (!lift) return state;
  const b = state.b.slice(), stack = b[lift.at], hand = stack.slice(-lift.count);
  if (!lift.drops.length) return state;
  b[lift.at] = stack.slice(0, -lift.count);
  let k = 0;
  T.squaresOf(state.n, lift).forEach((s, i) => { b[s] += hand.slice(k, (k += lift.drops[i])); });
  return { ...state, b };
}

/* ---------- drawing ---------- */

function buildBoard(n) {
  boardEl.dataset.n = n;
  boardEl.textContent = "";
  cells = Array.from({ length: n * n }, (_, i) => {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "ps-plain square";
    el.dataset.i = i;
    boardEl.append(el);
    return el;
  });
}
// Arrow keys go to the next square that can be used, and the keyboard keeps its place when one turns off.
const keys = Playset.grid.keys(boardEl, { cells: () => cells, cols: () => Math.sqrt(cells.length) });

const pieceHtml = (piece, cls = "") => `<span class="piece ${colorOf(piece)} ${T.kindOf(piece)}${cls}"></span>`;
const MOST = 7; // strips there's room for beside a piece

/** The stack on a square: the top piece, and strips for what's under it. */
function stackHtml(stack, cls = "") {
  if (!stack) return "";
  const under = [...stack.slice(0, -1)], seen = under.slice(-MOST);
  return (under.length ? `<span class="pile">${seen.map((p) => `<i class="${colorOf(p)}"></i>`).join("")}${under.length > MOST ? `<b>${under.length}</b>` : ""}</span>` : "") + pieceHtml(T.topOf(stack), cls);
}

/** Set an element's insides, only when they've changed, so nothing on the move is rebuilt. */
function setHtml(el, html) {
  if (el.dataset.html === html) return;
  el.dataset.html = html;
  el.innerHTML = html;
}

function render(minnie) {
  const { state, player } = shown(minnie), { n } = state, editing = !!minnie.editing;
  const drawn = !editing && minnie.isDrawByRepetition(); // the same position came up a third time
  const over = !editing && (T.isOver(state) || drawn), aiTurn = minnie.isAiTurn(); // MinnieMax is choosing its own move
  const live = !editing && !over && !aiTurn, opening = T.isOpening(state), hand = 2 * player - 2;
  if (cells.length !== n * n) buildBoard(n);
  if (opening || !state.r[hand + (kind === "c" ? 1 : 0)]) kind = "f";
  const best = live && scores && !lift ? scores[0].move : null;
  const bestAt = best && !best.put ? T.squaresOf(n, best) : [];
  const last = editing ? null : T.lastMove(minnie.history), lastAt = last ? [last.at, ...(last.put ? [] : T.squaresOf(n, last))] : [];
  const view = halfway(state), going = live ? goingOn(state) : [], at = lift ? here(n) : -1, left = lift ? lift.count - sum(lift.drops) : 0;
  // Where the next piece in hand could go: one square on, or one more on this one.
  const targets = new Set(going.filter((m) => m.drops.length > lift.drops.length).map((m) => T.squaresOf(n, m)[lift.drops.length]));

  cells.forEach((el, i) => {
    const stack = view.b[i], top = stack && T.topOf(stack), mine = stack && T.ownerOf(T.topOf(state.b[i] || stack)) === player;
    let html = stackHtml(stack, best && !best.put && best.at === i ? " is-suggested" : "");
    if (best && best.put && best.at === i) html += pieceHtml(T.PIECE[T.colorToPut(state, player)][best.put], " is-suggested ghost-move");
    const k = bestAt.indexOf(i);
    if (k >= 0) html += `<span class="count">+${best.drops[k]}</span>`;
    if (lift && i === at) html += `<span class="count">${left}</span>`;
    setHtml(el, html);
    const target = targets.has(i);
    el.className = `ps-plain square${lastAt.includes(i) && !lift ? " last" : ""}${target ? " target" : ""}${lift && i === lift.at && !lift.drops.length ? " lifted" : ""}`;
    el.disabled = !(editing || target || (live && (lift ? i === at : !stack || (mine && !opening && T.slides(state, i).length))));
    let label = `${nameOf(i, n)}: ${stack ? pieceName(top) + (stack.length > 1 ? `, on top of ${plural(stack.length - 1, "piece")}` : "") : "empty"}`;
    if (editing) label += ", tap to change";
    else if (target) label += ", leave a piece here";
    else if (lift && i === at) label += `, ${left} in your hand${lift.drops.length ? ", tap to leave one more" : ", tap to lift fewer"}`;
    if (best && best.at === i) label += best.put ? `, best move: put a ${KINDS[best.put].toLowerCase()} here` : ", best move: move this stack";
    if (k >= 0) label += `, best move: leave ${best.drops[k]} here`;
    if (lastAt.includes(i)) label += ", last move";
    el.setAttribute("aria-label", label);
  });
  boardEl.classList.toggle("editing", editing);

  // The kind of piece to put down, or what to do with the stack in hand.
  kindsEl.hidden = editing || !!lift || opening || over;
  setHtml(kindsEl, ["f", "s", ...(T.STONES[n][1] ? ["c"] : [])].map((k) => `<button type="button" data-kind="${k}">${KINDS[k]}</button>`).join(""));
  kindsEl.querySelectorAll("button").forEach((el) => {
    const k = el.dataset.kind, isBest = !!best && best.put === k && k !== kind;
    el.setAttribute("aria-pressed", String(k === kind));
    el.disabled = aiTurn || !state.r[hand + (k === "c" ? 1 : 0)];
    el.classList.toggle("best", isBest);
  });
  liftedEl.hidden = !lift;
  if (lift) {
    dropEl.disabled = !lift.drops.length || !going.some((m) => m.drops.length === lift.drops.length);
    dropEl.textContent = `Leave ${left > 1 ? `all ${left}` : "it"} here`;
  }
  paletteEl.hidden = !editing;
  if (editing) {
    setHtml(paletteEl, [..."wWCbBD", ""].filter((p) => T.STONES[n][1] || !"CD".includes(p) || !p).map((p) => `<button type="button" class="ps-plain" data-piece="${p}" aria-label="${p ? pieceName(p) : "Take the top piece off"}">${p ? pieceHtml(p) : '<svg viewBox="0 0 24 24" aria-hidden="true" width="24" height="24" fill="none" stroke="#2a1d0e" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>'}</button>`).join(""));
    paletteEl.querySelectorAll("button").forEach((el) => el.setAttribute("aria-pressed", String(el.dataset.piece === brush)));
  }

  const [white, black] = T.flatsOf(state), { r } = state;
  leftEl.textContent = `White: ${plural(white, "flat")}, ${r[0]} left · Black: ${plural(black, "flat")}, ${r[2]} left`;

  statusEl.classList.toggle("is-over", over);
  if (drawn) statusEl.textContent = "A draw: the same position came up three times.";
  else if (over) statusEl.textContent = state.w === "d" ? "A draw" : `${COLORS[state.w === "w" ? 1 : 2]} wins!`;
  else statusEl.innerHTML = `<span class="ps-dot dot-${COLORS[player].toLowerCase()}"></span>${COLORS[player]} to move`;
  hintEl.textContent = hintText(minnie, state, player, { over, drawn, aiTurn, opening });
  undoEl.disabled = !minnie.canUndo();
  turnEl.textContent = `${COLORS[T.other(player)]}'s turn instead`;
  turnEl.disabled = aiTurn || over;
  editEl.textContent = editing ? "Done" : "Edit board";
  editEl.disabled = editing ? !asItWas(minnie) && !!T.problemWith(state) : aiTurn;
  editEl.classList.toggle("ps-btn--primary", editing);
  clearEl.hidden = !editing;
  sizeEl.querySelectorAll("button").forEach((el) => { el.setAttribute("aria-pressed", String(+el.dataset.n === n)); el.disabled = editing; });
  keys.keep();
}

function hintText(minnie, state, player, { over, drawn, aiTurn, opening }) {
  const me = COLORS[player], them = COLORS[T.other(player)], { n } = state;
  if (minnie.editing) {
    const wrong = !asItWas(minnie) && T.problemWith(state);
    if (wrong.why === "caps") return `That's more capstones than ${COLORS[wrong.player]} has.`;
    if (wrong.why === "stones") return `That's more stones than ${COLORS[wrong.player]} has.`;
    if (wrong.why === "over") return "That game would be over.";
    return "Pick a piece, then tap squares to add it on top, or ✕ to take the top piece off. Build stacks from the bottom up.";
  }
  if (drawn) return "Undo a move, edit the board or start a new game.";
  if (over) {
    const [white, black] = T.flatsOf(state), road = [1, 2].some((p) => T.hasRoad(T.rowsOf(state, p), n));
    return road ? "That's a road." : `No road, so it's down to flats: White has ${white} and Black has ${black}.`;
  }
  if (aiTurn) return `MinnieMax is choosing ${me}'s move…`;
  if (lift) return lift.drops.length ? "Tap this square to leave one more, or the next one to go on." : `Lifting ${lift.count}. Tap the stack again to lift one fewer, or a square beside it to go that way.`;
  if (!scores) return "Thinking…";
  const { move, depth } = scores[0];
  let what;
  if (opening) what = `put ${them}'s flat on ${nameOf(move.at, n)}`;
  else if (move.put) what = `put a ${KINDS[move.put].toLowerCase()} on ${nameOf(move.at, n)}`;
  else {
    const lifted = sum(move.drops), whole = state.b[move.at].length;
    what = `move ${lifted === whole ? (whole === 1 ? "the ringed piece" : "the ringed stack") : `the top ${lifted === 1 ? "piece" : lifted} of the ringed stack`} ${WAYS[move.way]}${move.drops.length > 1 ? `, leaving ${move.drops.join(", then ")}` : ""}`;
  }
  // MinnieMax isn't shown every move, so a win further off than this one is only likely.
  const { outcome, moves } = MinnieMax.readScore(scores[0], T.WIN), mine = Math.ceil(moves / 2);
  if (outcome === "win") return moves === 1 ? `Best move: ${what}. That wins!` : `Best move: ${what}. ${me} should win ${mine === 1 ? "from here" : `in ${mine} moves`}.`;
  if (outcome === "lose") return `Best try: ${what}. ${them} should win from here.`;
  return `Best move, looking ${plural(depth, "move")} ahead: ${what}.${opening ? ` The first turn puts down one of the other side's.` : ""}`;
}

/* ---------- showing a move happen ---------- */

/** How many times normal speed to play: the switch in the header (speed.js, shared by all the apps). */
const rate = () => window.AnimationSpeed?.rate() ?? 1;
let seen = null;   // the last step drawn, so only a new move is animated
let moving = [];   // the animations running now
let byHand = false; // was the last move walked square by square? Then it's been seen already.

function run(el, frames, options) {
  const a = el.animate(frames, { fill: "backwards", ...options });
  a.playbackRate = rate();
  moving.push(a);
  return a;
}

/** Stop what's playing: the board is up to date already, so it's just drawn as it is. */
function stopMoving() {
  moving.forEach((a) => a.cancel());
  moving = [];
  boardEl.querySelectorAll(".ghost").forEach((el) => el.remove());
}

/** A copy of a stack over its square, for something on its way or about to be covered. */
function ghost(stack, i) {
  const el = document.createElement("span"), cell = cells[i];
  el.className = "ghost";
  el.setAttribute("aria-hidden", "true");
  el.style.cssText = `height: var(--square); left: ${cell.offsetLeft}px; pointer-events: none; position: absolute; top: ${cell.offsetTop}px; width: var(--square); z-index: 3`;
  el.innerHTML = stackHtml(stack);
  boardEl.append(el);
  return el;
}

/**
 * Show the last move: a new piece lands, or a stack slides along and leaves its pieces on the way. The
 * board underneath is already up to date, so each square it reaches is covered until it gets there.
 */
function animate(minnie, before) {
  const move = T.lastMove(minnie.history);
  if (!move) return; // the board was edited, or the turn handed over
  const now = minnie.getState().state, { n } = now;
  if (move.put) {
    run(cells[move.at].querySelector(".piece"), [{ transform: "translateY(-14px) scale(1.25)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 220, easing: "ease-in" });
    minnie.minMoveTime = 560 / rate();
    return;
  }
  const STEP = move.drops.length > 1 ? 230 : 300, squares = T.squaresOf(n, move), time = STEP * move.drops.length;
  let hand = before.state.b[move.at].slice(-sum(move.drops));
  squares.forEach((s, k) => {
    // What's in hand slides from the square before.
    const from = cells[k ? squares[k - 1] : move.at], to = cells[s], el = ghost(hand, s);
    const a = run(el, [{ transform: `translate(${from.offsetLeft - to.offsetLeft}px, ${from.offsetTop - to.offsetTop}px)`, opacity: 1 }, { transform: "none", opacity: 1 }], { delay: k * STEP, duration: STEP, easing: squares.length > 1 ? "linear" : "ease-in-out", fill: "none" });
    el.style.opacity = 0; // only there while it moves
    a.onfinish = a.oncancel = () => el.remove();
    // The square shows what it had until then.
    const cover = document.createElement("span");
    cover.className = "ghost";
    cover.setAttribute("aria-hidden", "true");
    cover.style.cssText = `background: var(--ps-wood); border-radius: 6px; height: var(--square); left: ${to.offsetLeft}px; pointer-events: none; position: absolute; top: ${to.offsetTop}px; width: var(--square); z-index: 2`;
    cover.innerHTML = stackHtml(before.state.b[s]);
    boardEl.append(cover);
    const b = run(cover, [{ opacity: 1 }, { opacity: 1 }], { duration: (k + 1) * STEP, fill: "none" });
    b.onfinish = b.oncancel = () => cover.remove();
    hand = hand.slice(move.drops[k]);
  });
  minnie.minMoveTime = (time + 380) / rate(); // MinnieMax's next move waits for this one to play out
}

/* ---------- thinking ---------- */

function think(minnie) {
  scores = null;
  lift = null;
  render(minnie);
  minnie.getSuggestions().then((moves) => {
    if (!moves) return; // nothing to show, or the board has changed since
    scores = moves;
    render(minnie);
  });
}

/** Something changed: draw it, think about it, and show how it happened if it's a new step. */
function changed(minnie) {
  const { history } = minnie, now = history[history.length - 1], before = history[history.length - 2];
  const isNew = !!before && before === seen, walked = byHand;
  byHand = false;
  if (now !== seen) {
    seen = now;
    stopMoving();
    kind = "f";
  }
  matchVariant(minnie);
  think(minnie);
  if (isNew && !walked && !matchMedia("(prefers-reduced-motion: reduce)").matches) animate(minnie, before);
}

/* ---------- moves and tools ---------- */

function play(minnie, move) {
  if (minnie.editing || minnie.isAiTurn() || minnie.isDrawByRepetition()) return false;
  const { state, player } = current(minnie);
  if (!T.isLegal(state, player, move)) return false;
  const next = T.getNextState(state, player, move);
  minnie.pushState(next.state, next.player); // onChange thinks about the new board
  return true;
}

/** The stack in hand is all down: that's the move. */
function finish(minnie, drops) {
  const { at, way } = lift;
  byHand = true;
  lift = null;
  if (!play(minnie, { at, way, drops })) render(minnie);
}

function tap(minnie, i) {
  if (minnie.editing) return paint(minnie, i);
  if (minnie.isAiTurn() || minnie.isDrawByRepetition()) return;
  const { state, player } = current(minnie), { n } = state;
  if (!lift) {
    if (!state.b[i]) return play(minnie, { at: i, put: kind });
    if (T.ownerOf(T.topOf(state.b[i])) !== player || T.isOpening(state)) return;
    lift = { at: i, count: Math.min(n, state.b[i].length), way: -1, drops: [] };
    return render(minnie);
  }
  const at = here(n);
  if (i === at && !lift.drops.length) lift = lift.count > 1 ? { ...lift, count: lift.count - 1 } : null;
  else {
    const drops = lift.drops.slice();
    let { way } = lift;
    if (i === at) drops[drops.length - 1]++;
    else {
      if (way < 0) way = [0, 1, 2, 3].find((w) => T.step(n, at, w) === i);
      if (way === undefined || T.step(n, at, way) !== i) return;
      drops.push(1);
    }
    const next = { ...lift, way, drops }, was = lift;
    lift = next;
    if (!goingOn(state).length) { lift = was; return; }
    if (sum(drops) === lift.count) return finish(minnie, drops);
  }
  render(minnie);
}

/** While editing: add a piece on top of a square, or take the top one off. */
function paint(minnie, i) {
  const { b } = minnie.editing.state, stack = b[i];
  if (!brush) b[i] = stack.slice(0, -1);
  else {
    // A wall or a capstone can only be on top, so adding to it takes its place.
    const open = stack && T.kindOf(T.topOf(stack)) !== "f" ? stack.slice(0, -1) : stack;
    b[i] = open + brush;
  }
  render(minnie);
}

/** Keep the edited board as a new step, so Undo brings back the old one. */
function stopEditing(minnie) {
  const { n, b } = minnie.editing.state;
  if (T.problemWith({ n, b })) return asItWas(minnie) && minnie.cancelEditing();
  minnie.stopEditing(T.stateFor(n, b));
}

new MinnieMax({
  el: document.querySelector(".minniemax"),
  localStorageKey: STORAGE_KEY,
  forceHighlight: "This trainer is for finding good moves. It isn't a replacement for Tak, so the best move always shows. To play without it, get the real game.",
  initialState: T.initialState(),
  getMoves: ({ minnie, state, player }) => (isPast(minnie, state) ? T.allMoves : T.getMoves)(state, player),
  getNextState: ({ state, player, move }) => T.getNextState(state, player, move),
  getStateScore: ({ state, player, movesRemaining }) => T.getStateScore(state, player, movesRemaining),
  isGameOver: ({ state }) => T.isOver(state),
  getStateKey: ({ state, player }) => T.keyOf(state) + player,
  isValidState: ({ state }) => T.isValid(state),
  onChange: ({ minnie }) => changed(minnie),
  onReady: ({ minnie }) => {
    seen = minnie.getState();
    const on = (el, selector, fn) => el.addEventListener("click", (e) => {
      const hit = e.target.closest(selector);
      if (hit) fn(hit);
    });
    on(boardEl, ".square", (el) => tap(minnie, +el.dataset.i));
    on(kindsEl, "button", (el) => { kind = el.dataset.kind; render(minnie); });
    on(paletteEl, "button", (el) => { brush = el.dataset.piece; render(minnie); });
    on(sizeEl, "button", (el) => minnie.pushState(T.initialState(+el.dataset.n), 1)); // a new game, as a step so Undo brings the old one back
    dropEl.addEventListener("click", () => {
      const drops = lift.drops.slice();
      drops[drops.length - 1] += lift.count - sum(drops);
      finish(minnie, drops);
    });
    backEl.addEventListener("click", () => { lift = null; render(minnie); });
    undoEl.addEventListener("click", () => minnie.undo());
    turnEl.addEventListener("click", () => minnie.switchTurn());
    editEl.addEventListener("click", stopMoving);
    editEl.addEventListener("click", () => {
      if (minnie.editing) return stopEditing(minnie);
      lift = null;
      minnie.startEditing();
    });
    clearEl.addEventListener("click", () => {
      if (!minnie.editing) return;
      minnie.editing.state.b.fill("");
      render(minnie);
    });
    window.TakApp = {
      minnie, play,
      get scores() { return scores; },
      get editing() { return !!minnie.editing; },
      get lift() { return lift; },
    };
  },
});

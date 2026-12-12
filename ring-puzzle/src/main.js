import OBR from "@owlbear-rodeo/sdk";
import "../style.css";

const CENTER = 400;
const STATE_KEY = "ru.codex.seal-rings/state";
const LOCAL_KEY = "seal-rings-board-v1";
const RING_DEFS = {
  outer: { count: 16, inner: 278, outer: 378, color: "outer" },
  middle: { count: 8, inner: 174, outer: 269, color: "middle" },
  inner: { count: 4, inner: 82, outer: 164, color: "inner" },
};

let board = createBoard();
let sharedRoom = false;
const selected = { ring: null, index: null };
const ringElements = Object.fromEntries(
  Object.keys(RING_DEFS).map((name) => [name, document.getElementById(`${name}-ring`)]),
);

function createBoard() {
  return Object.fromEntries(Object.entries(RING_DEFS).map(([name, ring]) => [name, {
    rotation: 0,
    tiles: Array.from({ length: ring.count }, (_, i) => i + 1),
  }]));
}

function normalizeBoard(value) {
  const clean = createBoard();
  for (const [name, ring] of Object.entries(RING_DEFS)) {
    const saved = value?.[name];
    if (!saved) continue;
    clean[name].rotation = Number.isInteger(saved.rotation) ? ((saved.rotation % ring.count) + ring.count) % ring.count : 0;
    if (Array.isArray(saved.tiles) && saved.tiles.length === ring.count && saved.tiles.every(Number.isFinite)) {
      clean[name].tiles = saved.tiles.map(Number);
    }
  }
  return clean;
}

function polar(radius, angle) {
  const radians = (angle * Math.PI) / 180;
  return { x: CENTER + radius * Math.cos(radians), y: CENTER + radius * Math.sin(radians) };
}

function sectorPath(start, end, inner, outer) {
  const a = polar(outer, start);
  const b = polar(outer, end);
  const c = polar(inner, end);
  const d = polar(inner, start);
  const largeArc = end - start > 180 ? 1 : 0;
  return `M ${a.x} ${a.y} A ${outer} ${outer} 0 ${largeArc} 1 ${b.x} ${b.y} L ${c.x} ${c.y} A ${inner} ${inner} 0 ${largeArc} 0 ${d.x} ${d.y} Z`;
}

function renderRing(name) {
  const definition = RING_DEFS[name];
  const current = board[name];
  const element = ringElements[name];
  const step = 360 / definition.count;
  const degrees = current.rotation * step;

  // Use one CSS transform around the SVG viewBox center. Mixing an SVG transform
  // attribute with a CSS transform origin made the ring translate off the wheel.
  element.style.transform = `rotate(${degrees}deg)`;
  element.replaceChildren();

  for (let index = 0; index < definition.count; index += 1) {
    const start = -90 + index * step;
    const end = start + step;
    const middle = (start + end) / 2;
    const labelRadius = (definition.inner + definition.outer) / 2;
    const label = polar(labelRadius, middle);
    const diamondSize = name === "inner" ? 9 : 7;
    const group = document.createElementNS("http://www.w3.org/2000/svg", "g");
    group.classList.add("tile");
    group.dataset.ring = name;
    group.dataset.index = String(index);
    group.setAttribute("role", "button");
    group.setAttribute("tabindex", "0");
    group.setAttribute("aria-label", `${ringLabel(name)}, ячейка ${String(current.tiles[index]).padStart(2, "0")}`);

    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", sectorPath(start + 1, end - 1, definition.inner, definition.outer));
    path.classList.add("sector", definition.color);
    if (selected.ring === name && selected.index === index) path.classList.add("selected");
    group.append(path);

    const diamond = document.createElementNS("http://www.w3.org/2000/svg", "path");
    diamond.classList.add("tile-diamond");
    diamond.setAttribute("d", `M ${label.x} ${label.y - diamondSize} L ${label.x + diamondSize} ${label.y} L ${label.x} ${label.y + diamondSize} L ${label.x - diamondSize} ${label.y} Z`);
    group.append(diamond);

    const number = document.createElementNS("http://www.w3.org/2000/svg", "text");
    number.classList.add("tile-number");
    number.setAttribute("x", label.x);
    number.setAttribute("y", label.y + diamondSize + (name === "inner" ? 13 : 11));
    number.textContent = String(current.tiles[index]).padStart(2, "0");
    group.append(number);

    group.addEventListener("click", () => chooseCell(name, index));
    group.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        chooseCell(name, index);
      }
    });
    element.append(group);
  }
}

function ringLabel(name) {
  return { outer: "Внешнее кольцо", middle: "Среднее кольцо", inner: "Внутреннее кольцо" }[name];
}

function areNeighbors(a, b, count) {
  const distance = Math.abs(a - b);
  return distance === 1 || distance === count - 1;
}

async function chooseCell(name, index) {
  const instruction = document.getElementById("instruction");
  if (selected.ring === null) {
    selected.ring = name;
    selected.index = index;
    instruction.textContent = "Теперь выберите соседнюю ячейку этого кольца.";
    renderAll();
    return;
  }

  if (selected.ring === name && areNeighbors(selected.index, index, RING_DEFS[name].count)) {
    const first = selected.index;
    selected.ring = null;
    selected.index = null;
    await changeBoard((next) => {
      [next[name].tiles[first], next[name].tiles[index]] = [next[name].tiles[index], next[name].tiles[first]];
    });
    instruction.textContent = "Ячейки поменялись местами. Продолжайте собирать узор.";
    return;
  }

  if (selected.ring === name && selected.index === index) {
    selected.ring = null;
    selected.index = null;
    instruction.textContent = "Выберите ячейку, затем соседнюю в том же кольце, чтобы поменять их местами.";
  } else {
    selected.ring = name;
    selected.index = index;
    instruction.textContent = "Выберите соседнюю ячейку в этом кольце.";
  }
  renderAll();
}

async function changeBoard(change) {
  if (sharedRoom && OBR.isReady) {
    const metadata = await OBR.room.getMetadata();
    const latest = normalizeBoard(metadata[STATE_KEY] || board);
    change(latest);
    await OBR.room.setMetadata({ [STATE_KEY]: latest });
    board = latest;
  } else {
    change(board);
    try { localStorage.setItem(LOCAL_KEY, JSON.stringify(board)); } catch { /* local preview can run with storage disabled */ }
  }
  renderAll();
}

function renderAll() {
  Object.keys(RING_DEFS).forEach(renderRing);
}

document.querySelectorAll(".ring-control").forEach((control) => {
  control.querySelectorAll("[data-turn]").forEach((button) => {
    button.addEventListener("click", async () => {
      const name = control.dataset.ring;
      selected.ring = null;
      selected.index = null;
      await changeBoard((next) => {
        const ring = next[name];
        ring.rotation = (ring.rotation + Number(button.dataset.turn) + RING_DEFS[name].count) % RING_DEFS[name].count;
      });
      document.getElementById("instruction").textContent = `${ringLabel(name)} повёрнуто. Можно повернуть ещё или поменять соседние ячейки.`;
    });
  });
});

document.getElementById("reset").addEventListener("click", async () => {
  selected.ring = null;
  selected.index = null;
  await changeBoard((next) => {
    for (const name of Object.keys(RING_DEFS)) {
      next[name].rotation = 0;
      next[name].tiles = Array.from({ length: RING_DEFS[name].count }, (_, i) => i + 1);
    }
  });
  document.getElementById("instruction").textContent = "Выберите ячейку, затем соседнюю в том же кольце, чтобы поменять их местами.";
});

function loadLocalBoard() {
  try {
    const saved = JSON.parse(localStorage.getItem(LOCAL_KEY) || "null");
    if (saved) board = normalizeBoard(saved);
  } catch { /* start with the default board */ }
  renderAll();
}

function connectToRoom() {
  OBR.onReady(async () => {
    sharedRoom = true;
    const metadata = await OBR.room.getMetadata();
    board = normalizeBoard(metadata[STATE_KEY] || board);
    if (!metadata[STATE_KEY]) await OBR.room.setMetadata({ [STATE_KEY]: board });
    renderAll();
    OBR.room.onMetadataChange((nextMetadata) => {
      if (nextMetadata[STATE_KEY]) {
        board = normalizeBoard(nextMetadata[STATE_KEY]);
        selected.ring = null;
        selected.index = null;
        renderAll();
      }
    });
  });
}

if (OBR.isAvailable) connectToRoom();
else loadLocalBoard();

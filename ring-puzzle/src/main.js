import OBR from "@owlbear-rodeo/sdk";
import "../style.css";

const CENTER = 400;
const STATE_KEY = "ru.codex.seal-rings/state";
const LOCAL_KEY = "seal-rings-board-v1";
const RING_DEFS = {
  outer: { count: 16, start: 1, inner: 278, outer: 378, color: "outer" },
  middle: { count: 8, start: 17, inner: 174, outer: 269, color: "middle" },
  inner: { count: 4, start: 25, inner: 82, outer: 164, color: "inner" },
};
const EXCHANGE_MODES = {
  "outer-middle": { pairRing: "outer", singleRing: "middle" },
  "middle-inner": { pairRing: "middle", singleRing: "inner" },
};

let board = createBoard();
let sharedRoom = false;
let currentRole = "LOADING";
let currentPlayerId = null;
let partyPlayers = [];
let exchangeMode = "outer-middle";
const BUILD_ID = __BUILD_ID__;
const selected = { first: null, pair: null };
const ringElements = Object.fromEntries(
  Object.keys(RING_DEFS).map((name) => [name, document.getElementById(`${name}-ring`)]),
);

function createBoard() {
  const initial = Object.fromEntries(Object.entries(RING_DEFS).map(([name, ring]) => [name, {
    rotation: 0,
    tiles: initialTiles(name),
  }]));
  initial.allowedPlayerIds = [];
  return initial;
}

function initialTiles(name) {
  const ring = RING_DEFS[name];
  return Array.from({ length: ring.count }, (_, index) => ring.start + index);
}

function normalizeBoard(value) {
  const clean = createBoard();
  for (const [name, ring] of Object.entries(RING_DEFS)) {
    const saved = value?.[name];
    if (!saved) continue;
    clean[name].rotation = Number.isInteger(saved.rotation)
      ? ((saved.rotation % ring.count) + ring.count) % ring.count
      : 0;
    if (Array.isArray(saved.tiles) && saved.tiles.length === ring.count && saved.tiles.every(Number.isInteger)) {
      clean[name].tiles = saved.tiles.map(Number);
    }
  }
  const allTiles = Object.keys(RING_DEFS).flatMap((name) => clean[name].tiles);
  const tileCount = Object.values(RING_DEFS).reduce((total, ring) => total + ring.count, 0);
  const validTiles = allTiles.length === tileCount
    && new Set(allTiles).size === tileCount
    && allTiles.every((tile) => tile >= 1 && tile <= tileCount);
  if (!validTiles) {
    for (const name of Object.keys(RING_DEFS)) clean[name].tiles = initialTiles(name);
  }
  if (Array.isArray(value?.allowedPlayerIds)) {
    clean.allowedPlayerIds = [...new Set(value.allowedPlayerIds.filter((id) => typeof id === "string"))];
  }
  return clean;
}

const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char]));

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

function isSelected(name, index) {
  return (selected.first?.ring === name && selected.first.index === index)
    || (selected.pair?.ring === name && selected.pair.index === index);
}

function renderRing(name) {
  const definition = RING_DEFS[name];
  const current = board[name];
  const element = ringElements[name];
  const step = 360 / definition.count;
  const degrees = current.rotation * step;
  element.setAttribute("transform", `translate(${CENTER} ${CENTER}) rotate(${degrees}) translate(${-CENTER} ${-CENTER})`);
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
    if (isSelected(name, index)) path.classList.add("selected");
    group.append(path);

    const diamond = document.createElementNS("http://www.w3.org/2000/svg", "path");
    diamond.classList.add("tile-diamond");
    diamond.setAttribute("d", `M ${label.x} ${label.y - diamondSize} L ${label.x + diamondSize} ${label.y} L ${label.x} ${label.y + diamondSize} L ${label.x - diamondSize} ${label.y} Z`);
    group.append(diamond);

    const number = document.createElementNS("http://www.w3.org/2000/svg", "text");
    number.classList.add("tile-number");
    number.setAttribute("x", label.x);
    number.setAttribute("y", label.y + diamondSize + (name === "inner" ? 13 : 11));
    number.setAttribute("transform", `rotate(${-degrees} ${label.x} ${label.y})`);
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
  return { outer: "внешний", middle: "средний", inner: "внутренний" }[name];
}

function areNeighbors(a, b, count) {
  const distance = Math.abs(a - b);
  return distance === 1 || distance === count - 1;
}

function cellCenterAngle(name, index) {
  const definition = RING_DEFS[name];
  const step = 360 / definition.count;
  return -90 + (index + 0.5) * step + board[name].rotation * step;
}

function angleDistance(a, b) {
  return Math.abs(((a - b + 540) % 360) - 180);
}

function pairAlignsWithSingle(pairRing, first, second, singleRing, singleIndex) {
  const firstAngle = cellCenterAngle(pairRing, first) * Math.PI / 180;
  const secondAngle = cellCenterAngle(pairRing, second) * Math.PI / 180;
  const pairCenter = Math.atan2(Math.sin(firstAngle) + Math.sin(secondAngle), Math.cos(firstAngle) + Math.cos(secondAngle)) * 180 / Math.PI;
  return angleDistance(pairCenter, cellCenterAngle(singleRing, singleIndex)) < 0.01;
}

function clearSelection() {
  selected.first = null;
  selected.pair = null;
}

async function chooseCell(name, index) {
  const instruction = document.getElementById("instruction");
  const rule = EXCHANGE_MODES[exchangeMode];

  if (!selected.first) {
    if (name !== rule.pairRing) {
      instruction.textContent = `Сначала выберите ячейку на обруче «${ringLabel(rule.pairRing)}».`;
      return;
    }
    selected.first = { ring: name, index };
    selected.pair = null;
    instruction.textContent = "Теперь выберите соседнюю ячейку этого же обруча.";
    renderAll();
    return;
  }

  if (!selected.pair) {
    if (name === rule.pairRing && selected.first.index === index) {
      clearSelection();
      instruction.textContent = `Выберите две соседние ячейки на обруче «${ringLabel(rule.pairRing)}».`;
      renderAll();
      return;
    }
    if (name === rule.pairRing && areNeighbors(selected.first.index, index, RING_DEFS[name].count)) {
      selected.pair = { ring: name, index };
      instruction.textContent = `Пара выбрана. Выберите ячейку обруча «${ringLabel(rule.singleRing)}», совмещённую с ней. Если такой нет, поверните обруч.`;
    } else if (name === rule.pairRing) {
      selected.first = { ring: name, index };
      instruction.textContent = "Эти ячейки не соседние. Выберите первую ячейку пары ещё раз.";
    } else {
      instruction.textContent = `Сначала выберите две соседние ячейки на обруче «${ringLabel(rule.pairRing)}».`;
    }
    renderAll();
    return;
  }

  if (name !== rule.singleRing) {
    if (name === rule.pairRing) {
      selected.first = { ring: name, index };
      selected.pair = null;
      instruction.textContent = "Пара сброшена. Выберите соседнюю ячейку этого же обруча.";
      renderAll();
      return;
    }
    instruction.textContent = `Завершите перестановку, выбрав ячейку на обруче «${ringLabel(rule.singleRing)}».`;
    return;
  }

  if (!pairAlignsWithSingle(rule.pairRing, selected.first.index, selected.pair.index, rule.singleRing, index)) {
    instruction.textContent = "Эта ячейка не совмещена с выбранной парой. Поверните один из обручей и выберите ячейки, которые лежат друг напротив друга.";
    return;
  }

  const first = selected.first.index;
  const second = selected.pair.index;
  clearSelection();
  await changeBoard((next) => {
    const pair = next[rule.pairRing].tiles;
    const single = next[rule.singleRing].tiles;
    const firstValue = pair[first];
    const secondValue = pair[second];
    const singleValue = single[index];
    pair[first] = singleValue;
    pair[second] = firstValue;
    single[index] = secondValue;
  });
  instruction.textContent = "Три совмещённые ячейки обменялись значениями по кругу.";
}

async function changeBoard(change) {
  if (sharedRoom && currentRole === "PLAYER" && !board.allowedPlayerIds.includes(currentPlayerId)) return;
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

function renderAccessPanel() {
  const panel = document.getElementById("access-panel");
  const list = document.getElementById("players-list");
  if (!panel || !list) return;
  panel.hidden = currentRole !== "GM";
  if (currentRole !== "GM") return;

  const players = partyPlayers.filter((player) => player.role === "PLAYER");
  if (!players.length) {
    list.innerHTML = "<p class=\"no-players\">Игроки появятся здесь, когда подключатся к комнате.</p>";
    return;
  }
  list.innerHTML = players.map((player) => {
    const granted = board.allowedPlayerIds.includes(player.id);
    return `<label class="player-access">
      <input type="checkbox" data-player-access="${escapeHTML(player.id)}" ${granted ? "checked" : ""}>
      <span class="player-access-name">${escapeHTML(player.name || "Игрок")}</span>
      <span class="player-access-state">${granted ? "Допущен" : "Закрыто"}</span>
    </label>`;
  }).join("");
}

function renderAccessGate() {
  const locked = document.getElementById("locked-screen");
  const game = document.getElementById("game-layout");
  const allowed = !OBR.isAvailable || currentRole === "GM"
    || (currentRole === "PLAYER" && board.allowedPlayerIds.includes(currentPlayerId));
  locked.hidden = allowed;
  game.hidden = !allowed;
}

function renderAll() {
  Object.keys(RING_DEFS).forEach(renderRing);
  renderAccessPanel();
  renderAccessGate();
}

function updateInstructionForMode() {
  clearSelection();
  const rule = EXCHANGE_MODES[exchangeMode];
  document.getElementById("instruction").textContent = `Выберите две соседние ячейки обруча «${ringLabel(rule.pairRing)}», затем ячейку соседнего обруча, совмещённую с этой парой.`;
  document.querySelectorAll("[data-exchange-mode]").forEach((button) => {
    const active = button.dataset.exchangeMode === exchangeMode;
    button.classList.toggle("selected", active);
    button.setAttribute("aria-pressed", String(active));
  });
  renderAll();
}

document.querySelectorAll("[data-exchange-mode]").forEach((button) => {
  button.addEventListener("click", () => {
    exchangeMode = button.dataset.exchangeMode;
    updateInstructionForMode();
  });
});

document.getElementById("players-list").addEventListener("change", async (event) => {
  const input = event.target.closest("[data-player-access]");
  if (!input || currentRole !== "GM") return;
  const playerId = input.dataset.playerAccess;
  await changeBoard((next) => {
    const allowed = new Set(next.allowedPlayerIds);
    if (input.checked) allowed.add(playerId);
    else allowed.delete(playerId);
    next.allowedPlayerIds = [...allowed];
  });
  document.getElementById("access-status").textContent = input.checked
    ? "Доступ к механизму открыт."
    : "Доступ к механизму закрыт.";
});

document.querySelectorAll(".ring-control").forEach((control) => {
  control.querySelectorAll("[data-turn]").forEach((button) => {
    button.addEventListener("click", async () => {
      const name = control.dataset.ring;
      clearSelection();
      await changeBoard((next) => {
        const ring = next[name];
        ring.rotation = (ring.rotation + Number(button.dataset.turn) + RING_DEFS[name].count) % RING_DEFS[name].count;
      });
      const rule = EXCHANGE_MODES[exchangeMode];
      document.getElementById("instruction").textContent = `${ringLabel(name)} обруч повёрнут. Выберите совмещённую пару ячеек на обруче «${ringLabel(rule.pairRing)}».`;
    });
  });
});

document.getElementById("reset").addEventListener("click", async () => {
  clearSelection();
  await changeBoard((next) => {
    for (const name of Object.keys(RING_DEFS)) {
      next[name].rotation = 0;
      next[name].tiles = initialTiles(name);
    }
  });
  updateInstructionForMode();
});

function loadLocalBoard() {
  currentRole = "STANDALONE";
  try {
    const saved = JSON.parse(localStorage.getItem(LOCAL_KEY) || "null");
    if (saved) board = normalizeBoard(saved);
  } catch { /* start with the default board */ }
  updateInstructionForMode();
}

function connectToRoom() {
  OBR.onReady(async () => {
    sharedRoom = true;
    currentRole = await OBR.player.getRole();
    currentPlayerId = await OBR.player.getId();
    const metadata = await OBR.room.getMetadata();
    board = normalizeBoard(metadata[STATE_KEY] || board);
    if (!metadata[STATE_KEY]) await OBR.room.setMetadata({ [STATE_KEY]: board });

    if (currentRole === "GM") {
      partyPlayers = await OBR.party.getPlayers();
      OBR.party.onChange((players) => {
        partyPlayers = players;
        renderAccessPanel();
      });
    }

    renderAll();
    updateInstructionForMode();
    OBR.room.onMetadataChange((nextMetadata) => {
      if (nextMetadata[STATE_KEY]) {
        board = normalizeBoard(nextMetadata[STATE_KEY]);
        clearSelection();
        renderAll();
      }
    });
  });
}

if (OBR.isAvailable) connectToRoom();
else loadLocalBoard();

async function checkForDeploymentUpdate() {
  try {
    const url = new URL(`${import.meta.env.BASE_URL}build-info.json`, location.href);
    url.searchParams.set("check", `${BUILD_ID}-${Date.now()}`);
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) return;
    const deployment = await response.json();
    if (deployment.id && deployment.id !== BUILD_ID) {
      const reloadUrl = new URL(location.href);
      reloadUrl.searchParams.set("deployment", deployment.id);
      location.replace(reloadUrl.toString());
    }
  } catch {
    // Keep using the loaded version while offline or before the deployment is ready.
  }
}

if (BUILD_ID !== "dev") {
  window.setInterval(checkForDeploymentUpdate, 30_000);
  checkForDeploymentUpdate();
}

import OBR from "@owlbear-rodeo/sdk";
import "../style.css";

const CENTER = 400;
const STATE_KEY = "ru.codex.seal-rings/state";
const LOCAL_KEY = "seal-rings-board-v1";
const RING_DEFS = {
  outer: { count: 16, start: 1, inner: 290, outer: 378, color: "outer" },
  middle: { count: 8, start: 17, inner: 184, outer: 258, color: "middle" },
  inner: { count: 4, start: 25, inner: 82, outer: 152, color: "inner" },
};
const SYMBOLS = {
  1: { name: "Притяжение", kind: "эльфийский", meaning: "Притягивает энергию к механизму.", conflict: "Отталкивание" },
  2: { name: "Отталкивание", kind: "эльфийский", meaning: "Отталкивает энергию от механизма.", conflict: "Притяжение" },
  3: { name: "Втягивание", kind: "эльфийский", meaning: "Направляет энергию внутрь.", conflict: "Излучение" },
  4: { name: "Излучение", kind: "эльфийский", meaning: "Направляет энергию наружу.", conflict: "Втягивание" },
  5: { name: "Проводимость", kind: "эльфийский", meaning: "Обеспечивает передачу энергии.", conflict: "Изоляция" },
  6: { name: "Изоляция", kind: "эльфийский", meaning: "Препятствует передаче энергии.", conflict: "Проводимость" },
  7: { name: "Резонанс", kind: "эльфийский", meaning: "Согласует частоту энергии с механизмом.", conflict: "Глушение" },
  8: { name: "Глушение", kind: "эльфийский", meaning: "Подавляет колебания энергии.", conflict: "Резонанс" },
  9: { name: "Сжатие", kind: "эльфийский", meaning: "Концентрирует энергию.", conflict: "Сопротивление" },
  10: { name: "Сопротивление", kind: "эльфийский", meaning: "Противостоит движению энергии.", conflict: "Сжатие" },
  11: { name: "Точность", kind: "эльфийский", meaning: "Задаёт точное направление воздействия.", conflict: "Рассеивание" },
  12: { name: "Рассеивание", kind: "эльфийский", meaning: "Размывает и распределяет энергию.", conflict: "Точность" },
  13: { name: "Поток", kind: "эльфийский", meaning: "Поддерживает непрерывное движение энергии.", conflict: "Застой" },
  14: { name: "Застой", kind: "эльфийский", meaning: "Останавливает движение энергии.", conflict: "Поток" },
  15: { name: "Плотность", kind: "эльфийский", meaning: "Сохраняет концентрацию энергии.", conflict: "Разрежение" },
  16: { name: "Разрежение", kind: "эльфийский", meaning: "Уменьшает концентрацию энергии.", conflict: "Плотность" },
  17: { name: "Усиление", kind: "тифлинский", meaning: "Увеличивает мощность энергии; его знак изображает пламя.", conflict: "Подавление" },
  18: { name: "Подавление", kind: "тифлинский", meaning: "Уменьшает интенсивность энергии.", conflict: "Усиление" },
  19: { name: "Разделение", kind: "тифлинский", meaning: "Отделяет энергию от источника.", conflict: "Связывание" },
  20: { name: "Связывание", kind: "тифлинский", meaning: "Соединяет разные потоки энергии.", conflict: "Разделение" },
  21: { name: "Стабилизация", kind: "тифлинский", meaning: "Удерживает энергию в устойчивом состоянии.", conflict: "Разрушение" },
  22: { name: "Разрушение", kind: "тифлинский", meaning: "Нарушает структуру энергии.", conflict: "Стабилизация" },
  23: { name: "Преобразование", kind: "тифлинский", meaning: "Меняет свойства энергии.", conflict: "Рассеивание потока" },
  24: { name: "Рассеивание потока", kind: "тифлинский", meaning: "Размывает и распределяет поток энергии.", conflict: "Преобразование" },
  25: { name: "Поглощение", kind: "гоблинский", meaning: "Забирает энергию и направляет её внутрь." },
  26: { name: "Высвобождение", kind: "гоблинский", meaning: "Выпускает накопленную энергию наружу." },
  27: { name: "Неизвестный знак", kind: "гоблинский", meaning: "" },
  28: { name: "Неизвестный знак", kind: "гоблинский", meaning: "" },
};
const SYMBOL_GLYPHS = {
  1: "M16 4 25 15 18 13 16 28 14 13 7 15Z",
  2: "M16 4 18 12 26 8 21 16 28 21 19 21 18 29 14 21 5 24 11 17 5 11 14 13Z",
  3: "M7 5H25L20 14V23L16 28 12 23V14Z M12 11H20",
  4: "M16 3 19 12 28 8 22 17 28 24 18 21 14 29 13 19 4 18 12 13Z",
  5: "M8 8 16 16 24 8M8 24 16 16 24 24 M6 8a2 2 0 1 0 4 0 2 2 0 1 0-4 0 M22 8a2 2 0 1 0 4 0 2 2 0 1 0-4 0 M6 24a2 2 0 1 0 4 0 2 2 0 1 0-4 0 M22 24a2 2 0 1 0 4 0 2 2 0 1 0-4 0",
  6: "M16 4 26 8V16C26 22 21 26 16 29 11 26 6 22 6 16V8Z M11 16H21",
  7: "M4 10Q10 3 16 10T28 10 M4 17Q10 10 16 17T28 17 M4 24Q10 17 16 24T28 24",
  8: "M7 7V25 M13 10V22 M19 7V25 M25 10V22 M4 28H28",
  9: "M6 16 16 5 26 16 16 27Z M10 16H22",
  10: "M5 8H27 M5 16H27 M5 24H27 M9 5V27 M23 5V27",
  11: "M16 4V10 M16 22V28 M4 16H10 M22 16H28 M11 11 21 21 M21 11 11 21 M16 13V19 M13 16H19",
  12: "M7 8 9 10 M22 6 24 9 M17 13 19 15 M5 21 8 20 M13 25 15 22 M24 22 27 24",
  13: "M5 9C10 4 21 4 26 9 M5 16C10 11 21 11 26 16 M5 23C10 18 21 18 26 23 M22 6 27 9 23 13",
  14: "M16 4A12 12 0 1 1 15.9 4 M7 16H25 M10 11 22 21",
  15: "M8 7 16 4 24 7 27 16 24 25 16 28 8 25 5 16Z M8 7 16 12 24 7 M16 12V28 M5 16 16 12 27 16",
  16: "M4 22C9 20 9 12 16 8 20 5 24 5 28 4 26 10 23 15 19 18 14 22 9 21 4 22Z M9 19 22 8",
  17: "M17 4C19 10 27 12 24 21 22 28 11 29 7 23 3 17 10 13 12 8 13 13 17 12 17 4Z M13 23C17 24 20 20 18 16",
  18: "M6 6H26V11H6Z M9 14H23V19H9Z M12 22H20V27H12Z",
  19: "M5 8H14L18 16 14 24H5 M18 16H27 M22 11 27 16 22 21",
  20: "M7 8C7 3 15 3 16 9 17 15 25 15 25 9 25 4 17 4 16 10 15 16 7 16 7 22 7 28 15 28 16 22 17 16 25 16 25 22",
  21: "M7 7H25V25H7Z M12 12H20V20H12Z M16 4V7 M16 25V28 M4 16H7 M25 16H28",
  22: "M17 4 12 13 18 15 11 28 M5 8 9 10 M22 6 25 9 M5 22 8 20 M23 22 27 24",
  23: "M5 16H14 M10 12 14 16 10 20 M18 8 25 16 18 24 14 16Z M20 16H24",
  24: "M6 8C12 8 12 14 18 14 M6 16C12 16 12 22 18 22 M20 8 26 5 M20 16H28 M20 24 26 27",
  25: "M20 6C11 4 5 10 7 17 9 23 18 24 21 19 24 14 18 10 14 13 11 15 13 19 16 18 M21 7 24 11 19 12",
  26: "M6 6H26V26H6Z M10 16H22 M18 11 23 16 18 21 M10 10V22",
  27: "M8 6 24 26 M24 6 8 26 M16 4V28 M4 16H28",
  28: "M7 7H25V25H7Z M11 11 21 21 M21 11 11 21 M16 4V7 M16 25V28",
};
const FORMULAS = [
  { title: "Извлечение энергии", goblin: 25, tifling: [19, 17], elven: [1, 3, 5, 7] },
  { title: "Высвобождение энергии", goblin: 26, tifling: [23, 21], elven: [4, 5, 9, 6] },
];
const EXCHANGE_PAIRS = [["outer", "middle"], ["middle", "inner"]];

let board = createBoard();
let sharedRoom = false;
let currentRole = "LOADING";
let currentPlayerId = null;
let partyPlayers = [];
const BUILD_ID = __BUILD_ID__;
const ringElements = Object.fromEntries(
  Object.keys(RING_DEFS).map((name) => [name, document.getElementById(`${name}-ring`)]),
);

function createBoard() {
  const initial = Object.fromEntries(Object.entries(RING_DEFS).map(([name, ring]) => [name, {
    rotation: 0,
    tiles: initialTiles(name),
    colors: initialColors(name),
  }]));
  initial.allowedPlayerIds = [];
  initial.revealedNames = [];
  initial.revealedMeanings = [];
  initial.revealedConflicts = [];
  initial.hiddenIdentities = [];
  return initial;
}

function initialTiles(name) {
  const ring = RING_DEFS[name];
  return Array.from({ length: ring.count }, (_, index) => ring.start + index);
}

function colorForRing(name) {
  return { outer: "elven", middle: "tiefling", inner: "goblin" }[name];
}

function initialColors(name) {
  return Array(RING_DEFS[name].count).fill(colorForRing(name));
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
    if (Array.isArray(saved.colors) && saved.colors.length === ring.count && saved.colors.every((color) => ["elven", "tiefling", "goblin"].includes(color))) {
      clean[name].colors = [...saved.colors];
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
  for (const key of ["revealedNames", "revealedMeanings", "revealedConflicts", "hiddenIdentities"]) {
    if (Array.isArray(value?.[key])) clean[key] = [...new Set(value[key].filter((id) => Number.isInteger(id) && SYMBOLS[id]))];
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
    path.classList.add("sector", `color-${current.colors[index]}`);
    if (quadrantForCell(name, index) === 0) path.classList.add("main-sector");
    group.append(path);
    const grain = document.createElementNS("http://www.w3.org/2000/svg", "path");
    grain.classList.add("stone-grain");
    grain.setAttribute("d", path.getAttribute("d"));
    group.append(grain);

    const diamond = document.createElementNS("http://www.w3.org/2000/svg", "path");
    diamond.classList.add("tile-diamond");
    diamond.setAttribute("d", `M ${label.x} ${label.y - diamondSize} L ${label.x + diamondSize} ${label.y} L ${label.x} ${label.y + diamondSize} L ${label.x - diamondSize} ${label.y} Z`);
    group.append(diamond);

    const runeSize = name === "outer" ? 15 : 17;
    const runeGroup = document.createElementNS("http://www.w3.org/2000/svg", "g");
    runeGroup.classList.add("rune-mark", `color-${current.colors[index]}`);
    runeGroup.dataset.x = String(label.x);
    runeGroup.dataset.y = String(label.y);
    runeGroup.dataset.size = String(runeSize);
    runeGroup.setAttribute("transform", `translate(${label.x} ${label.y}) rotate(${-degrees}) scale(${runeSize / 16}) translate(-16 -16)`);
    const rune = document.createElementNS("http://www.w3.org/2000/svg", "path");
    rune.setAttribute("d", SYMBOL_GLYPHS[current.tiles[index]]);
    runeGroup.append(rune);
    group.append(runeGroup);

    const activeSymbol = SYMBOLS[current.tiles[index]];
    const identityHidden = activeSymbol && (board.hiddenIdentities.includes(current.tiles[index])
      || (activeSymbol.kind !== "эльфийский" && !board.revealedNames.includes(current.tiles[index])));
    group.setAttribute("aria-label", `${ringLabel(name)}, ${identityHidden ? "неизвестный знак" : activeSymbol?.name || "знак"}`);

    element.append(group);
  }
}

function ringLabel(name) {
  return { outer: "внешний", middle: "средний", inner: "центральный" }[name];
}

function cellCenterAngle(name, index) {
  const definition = RING_DEFS[name];
  const step = 360 / definition.count;
  return -90 + (index + 0.5) * step + board[name].rotation * step;
}

function normalizedAngle(degrees) {
  return ((degrees + 90) % 360 + 360) % 360;
}

function quadrantForCell(name, index) {
  return Math.floor(normalizedAngle(cellCenterAngle(name, index)) / 90);
}

function orientMarks(name, degrees) {
  ringElements[name].querySelectorAll(".rune-mark").forEach((mark) => {
    const { x, y, size } = mark.dataset;
    mark.setAttribute("transform", `translate(${x} ${y}) rotate(${-degrees}) scale(${Number(size) / 16}) translate(-16 -16)`);
  });
}

function symbolsInQuadrant(name, quadrant) {
  return board[name].tiles
    .map((symbol, index) => ({ symbol, index, angle: normalizedAngle(cellCenterAngle(name, index)) }))
    .filter((cell) => Math.floor(cell.angle / 90) === quadrant)
    .sort((a, b) => a.angle - b.angle)
    .map((cell) => cell.symbol);
}

function containsFormulaSymbols(actual, expected) {
  return actual.length === expected.length
    && expected.every((symbol) => actual.includes(symbol));
}

function opposingSignsAreSeparated(actual) {
  for (let first = 0; first < actual.length; first += 1) {
    for (let second = first + 1; second < actual.length; second += 1) {
      const firstSymbol = SYMBOLS[actual[first]];
      const secondSymbol = SYMBOLS[actual[second]];
      if (firstSymbol?.conflict === secondSymbol?.name && second - first < 2) return false;
    }
  }
  return true;
}

function evaluateFormulas() {
  return FORMULAS.find((formula) => [0, 1, 2, 3].some((quadrant) =>
    containsFormulaSymbols(symbolsInQuadrant("inner", quadrant), [formula.goblin])
    && containsFormulaSymbols(symbolsInQuadrant("middle", quadrant), formula.tifling)
    && containsFormulaSymbols(symbolsInQuadrant("outer", quadrant), formula.elven)
    && opposingSignsAreSeparated(symbolsInQuadrant("outer", quadrant))));
}

function renderKnowledgeBook() {
  const groups = document.getElementById("knowledge-groups");
  const kinds = ["гоблинский", "тифлинский", "эльфийский"];
  groups.innerHTML = kinds.map((kind) => {
    const entries = Object.entries(SYMBOLS).filter(([, symbol]) => symbol.kind === kind);
    const heading = { goblin: "Знаки центрального круга", tiefling: "Знаки среднего круга", elven: "Знаки внешнего круга" };
    const headingKey = { "гоблинский": "goblin", "тифлинский": "tiefling", "эльфийский": "elven" }[kind];
    return `<section class="knowledge-group"><h3>${heading[headingKey]}</h3><div class="knowledge-list">${entries.map(([rawId, symbol]) => {
      const id = Number(rawId);
      const hidden = board.hiddenIdentities.includes(id) || (kind !== "эльфийский" && !board.revealedNames.includes(id));
      const title = hidden ? "Неизвестный знак" : symbol.name;
      const meaning = hidden || (kind !== "эльфийский" && !board.revealedMeanings.includes(id)) ? "&nbsp;" : (symbol.meaning || "&nbsp;");
      const conflict = board.revealedConflicts.includes(id) ? (symbol.conflict || "Нет известных запретов.") : "";
      const controls = currentRole === "GM" ? `
        <button class="knowledge-action" data-reveal="identity" data-symbol="${id}">${hidden ? "Раскрыть" : "Скрыть символ"}</button>
        ${symbol.conflict ? `<button class="knowledge-action secondary" data-reveal="conflict" data-symbol="${id}">${conflict ? "Скрыть запрет" : "Нельзя сочетать"}</button>` : ""}` : "";
      return `<article class="knowledge-entry"><svg class="knowledge-glyph ${colorForKind(kind)}" viewBox="0 0 32 32" aria-hidden="true"><path d="${SYMBOL_GLYPHS[id]}"/></svg>
        <div class="knowledge-copy"><h4>${escapeHTML(title)}</h4><p>${meaning === "&nbsp;" ? meaning : escapeHTML(meaning)}</p>
          ${conflict ? `<div class="knowledge-conflict">${kind === "эльфийский" ? "Противодействует:" : "Нельзя сочетать с:"} ${escapeHTML(symbol.conflict)}</div>` : ""}${controls}
        </div></article>`;
    }).join("")}</div></section>`;
  }).join("");
}

function colorForKind(kind) {
  return { "эльфийский": "color-elven", "тифлинский": "color-tiefling", "гоблинский": "color-goblin" }[kind];
}

document.getElementById("knowledge-groups").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-reveal]");
  if (!button || currentRole !== "GM") return;
  const id = Number(button.dataset.symbol);
  const action = button.dataset.reveal;
  await changeBoard((next) => {
    if (action === "identity") {
      const hidden = next.hiddenIdentities.includes(id) || (SYMBOLS[id].kind !== "эльфийский" && !next.revealedNames.includes(id));
      if (hidden) {
        next.hiddenIdentities = next.hiddenIdentities.filter((value) => value !== id);
        if (SYMBOLS[id].kind !== "эльфийский") {
          next.revealedNames = [...new Set([...next.revealedNames, id])];
          next.revealedMeanings = [...new Set([...next.revealedMeanings, id])];
        }
      } else {
        next.hiddenIdentities = [...new Set([...next.hiddenIdentities, id])];
      }
      return;
    }
    const key = "revealedConflicts";
    const values = new Set(next[key]);
    if (values.has(id)) values.delete(id);
    else values.add(id);
    next[key] = [...values];
  });
  renderKnowledgeBook();
});

document.getElementById("check-formula").addEventListener("click", async () => {
  const result = evaluateFormulas();
  let message;
  if (result?.goblin === 25) {
    message = "Формула поглощения изучена. Максимум HP увеличен на 2.";
  } else if (result?.goblin === 26) {
    message = "Формула высвобождения изучена. Вы получаете одну дополнительную ячейку заклинаний навсегда.";
  } else {
    message = "Механизм отторгает неверную формулу. Максимум HP уменьшен на 1.";
  }
  const overlay = document.getElementById("result-overlay");
  overlay.classList.toggle("success", Boolean(result));
  overlay.classList.toggle("failure", !result);
  document.getElementById("result-title").textContent = result ? "Формула изучена" : "Формула неверна";
  document.getElementById("result-message").textContent = message;
  await changeBoard((next) => {
    for (const name of Object.keys(RING_DEFS)) {
      next[name].rotation = 0;
      next[name].tiles = initialTiles(name);
      next[name].colors = initialColors(name);
    }
  });
  overlay.hidden = false;
});

document.getElementById("result-close").addEventListener("click", () => {
  document.getElementById("result-overlay").hidden = true;
});

function angleDistance(a, b) {
  return Math.abs(((((a - b + 180) % 360) + 360) % 360) - 180);
}

function pairAlignsWithSingle(pairRing, first, second, singleRing, singleIndex) {
  const firstAngle = cellCenterAngle(pairRing, first) * Math.PI / 180;
  const secondAngle = cellCenterAngle(pairRing, second) * Math.PI / 180;
  const pairCenter = Math.atan2(Math.sin(firstAngle) + Math.sin(secondAngle), Math.cos(firstAngle) + Math.cos(secondAngle)) * 180 / Math.PI;
  return angleDistance(pairCenter, cellCenterAngle(singleRing, singleIndex)) < 0.01;
}

function renderExchangeArrows() {
  const layer = document.getElementById("exchange-arrows");
  const svg = (tag) => document.createElementNS("http://www.w3.org/2000/svg", tag);
  layer.replaceChildren();
  for (const [pairRing, singleRing] of EXCHANGE_PAIRS) {
    const pairDefinition = RING_DEFS[pairRing];
    const radius = (pairDefinition.inner + RING_DEFS[singleRing].outer) / 2;
    const step = 360 / pairDefinition.count;
    for (let first = 0; first < pairDefinition.count; first += 1) {
      const second = (first + 1) % pairDefinition.count;
      for (let single = 0; single < RING_DEFS[singleRing].count; single += 1) {
        if (!pairAlignsWithSingle(pairRing, first, second, singleRing, single)) continue;
        const angle = -90 + (first + 1 + board[pairRing].rotation) * step;
        const point = polar(radius, angle);
        const arrow = svg("g");
        arrow.classList.add("exchange-arrow");
        arrow.setAttribute("transform", `translate(${point.x} ${point.y})`);
        arrow.setAttribute("role", "button");
        arrow.setAttribute("tabindex", "0");
        const label = `Переставить три знака. ${ringLabel(pairRing)} и ${ringLabel(singleRing)}, участок ${single + 1}`;
        arrow.setAttribute("aria-label", label);
        const title = svg("title");
        title.textContent = label;
        const circle = svg("circle");
        circle.setAttribute("r", "17");
        const icon = svg("path");
        icon.setAttribute("d", "M 10 -1 A 10 10 0 1 1 3 -9 L 9 -4 M 9 -11 L 9 -4 L 2 -4");
        arrow.append(title, circle, icon);
        const affected = [[pairRing, first], [pairRing, second], [singleRing, single]];
        const preview = (active) => {
          for (const [ring, index] of affected) {
            ringElements[ring].querySelector(`[data-index="${index}"] .sector`)?.classList.toggle("exchange-preview", active);
          }
        };
        arrow.addEventListener("pointerenter", () => preview(true));
        arrow.addEventListener("pointerleave", () => preview(false));
        arrow.addEventListener("focus", () => preview(true));
        arrow.addEventListener("blur", () => preview(false));
        const exchange = async () => {
          await changeBoard((next) => {
            const pair = next[pairRing];
            const inner = next[singleRing];
            for (const key of ["tiles", "colors"]) {
              const a = pair[key][first];
              const b = pair[key][second];
              pair[key][first] = inner[key][single];
              pair[key][second] = a;
              inner[key][single] = b;
            }
          });
          document.getElementById("instruction").textContent = "Три знака переставлены по кругу.";
        };
        arrow.addEventListener("click", exchange);
        arrow.addEventListener("keydown", (event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            exchange();
          }
        });
        layer.append(arrow);
      }
    }
  }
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
  document.getElementById("reset").hidden = currentRole !== "GM" && currentRole !== "STANDALONE";
}

const wheel = document.getElementById("wheel");
let drag = null;

function pointerAngle(event) {
  const point = wheel.createSVGPoint();
  point.x = event.clientX;
  point.y = event.clientY;
  const local = point.matrixTransform(wheel.getScreenCTM().inverse());
  return Math.atan2(local.y - CENTER, local.x - CENTER) * 180 / Math.PI;
}

async function rotateRing(name, steps) {
  if (!steps) return;
  await changeBoard((next) => {
    const count = RING_DEFS[name].count;
    next[name].rotation = ((next[name].rotation + steps) % count + count) % count;
  });
}

wheel.addEventListener("pointerdown", (event) => {
  const tile = event.target.closest(".tile");
  if (!tile || event.button !== 0 || drag) return;
  const name = tile.dataset.ring;
  drag = { name, id: event.pointerId, lastAngle: pointerAngle(event), delta: 0, rotation: board[name].rotation };
  wheel.setPointerCapture(event.pointerId);
  wheel.classList.add("is-dragging");
  event.preventDefault();
});

wheel.addEventListener("pointermove", (event) => {
  if (!drag || drag.id !== event.pointerId) return;
  const angle = pointerAngle(event);
  drag.delta += ((((angle - drag.lastAngle + 180) % 360) + 360) % 360) - 180;
  drag.lastAngle = angle;
  const degrees = drag.rotation * 360 / RING_DEFS[drag.name].count + drag.delta;
  ringElements[drag.name].setAttribute("transform", `translate(${CENTER} ${CENTER}) rotate(${degrees}) translate(${-CENTER} ${-CENTER})`);
  orientMarks(drag.name, degrees);
});

async function finishDrag(event, cancelled = false) {
  if (!drag || drag.id !== event.pointerId) return;
  const completed = drag;
  drag = null;
  wheel.classList.remove("is-dragging");
  if (wheel.hasPointerCapture(event.pointerId)) wheel.releasePointerCapture(event.pointerId);
  const steps = cancelled ? 0 : Math.round(completed.delta / (360 / RING_DEFS[completed.name].count));
  renderAll();
  if (steps) {
    await rotateRing(completed.name, steps);
    document.getElementById("instruction").textContent = "Обруч повёрнут. Нажмите стрелку в зазоре, чтобы переставить три знака.";
  }
}

wheel.addEventListener("pointerup", (event) => finishDrag(event));
wheel.addEventListener("pointercancel", (event) => finishDrag(event, true));
wheel.addEventListener("lostpointercapture", (event) => finishDrag(event, true));
wheel.addEventListener("keydown", async (event) => {
  const tile = event.target.closest(".tile");
  if (!tile || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
  event.preventDefault();
  const { ring, index } = tile.dataset;
  await rotateRing(ring, event.key === "ArrowRight" ? 1 : -1);
  ringElements[ring].querySelector(`[data-index="${index}"]`)?.focus();
});

function renderAll() {
  Object.keys(RING_DEFS).forEach(renderRing);
  renderExchangeArrows();
  renderAccessPanel();
  renderAccessGate();
  evaluateFormulas();
  renderKnowledgeBook();
}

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

document.getElementById("reset").addEventListener("click", async () => {
  if (OBR.isAvailable && currentRole !== "GM") return;
  await changeBoard((next) => {
    for (const name of Object.keys(RING_DEFS)) {
      next[name].rotation = 0;
      next[name].tiles = initialTiles(name);
      next[name].colors = initialColors(name);
    }
  });
});

function loadLocalBoard() {
  currentRole = "STANDALONE";
  try {
    const saved = JSON.parse(localStorage.getItem(LOCAL_KEY) || "null");
    if (saved) board = normalizeBoard(saved);
  } catch { /* start with the default board */ }
  renderAll();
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
    OBR.room.onMetadataChange((nextMetadata) => {
      if (nextMetadata[STATE_KEY]) {
        board = normalizeBoard(nextMetadata[STATE_KEY]);
        renderAll();
      }
    });
  });
}

if (OBR.isAvailable) connectToRoom();
else loadLocalBoard();
renderKnowledgeBook();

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

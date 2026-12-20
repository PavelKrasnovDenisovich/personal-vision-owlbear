import OBR, { buildCurve, MathM } from "@owlbear-rodeo/sdk";
import "./style.css";
import { version as extensionVersion } from "../package.json";
import { syncNativeVision } from "./native-vision.js";

const EXTENSION_ID = "ru.codex.personal-vision";
const STATE_KEY = `${EXTENSION_ID}/state`;
const LIGHT_MARKER_KEY = `${EXTENSION_ID}/light-marker`;
const PREVIEW_MODAL_ID = `${EXTENSION_ID}/gm-preview`;
const PREVIEW_ACTIVE_KEY = `${EXTENSION_ID}/preview-active`;
const WALL_MODE_ID = `${EXTENSION_ID}/draw-wall`;
const WALL_KIND_KEY = `${EXTENSION_ID}/wall-kind`;
const WALL_GUIDE_KEY = `${EXTENSION_ID}/wall-guide`;
const root = document.querySelector("#app");
const extensionUrl = (path) => {
  const url = new URL(path, location.href);
  url.searchParams.set("v", extensionVersion);
  return url;
};
let roomState = { assignments: {}, lights: {}, walls: {} };
let players = [];
let items = [];
let wallGuideSignature = null;
let gmPlayerId = null;
let wallEditTimer = null;
let visionResyncTimer = null;
let fogFilled = false;

const LIGHT_PRESETS = {
  candle: { name: "Свеча · малый свет", brightCells: 1, dimCells: 2, tint: false },
  torch: { name: "Факел · 20 + 20 футов", brightCells: 4, dimCells: 8, tint: false },
  lantern: { name: "Фонарь · 30 + 30 футов", brightCells: 6, dimCells: 12, tint: false },
};

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
const nameOf = (item) => item?.name || "Токен без имени";
const playerLabel = (player) => player.name || player.metadata?.name || `Игрок …${String(player.id).slice(-6)}`;
const characterTokens = () => items.filter((item) => item.layer === "CHARACTER" && item.type === "IMAGE");
const lightObjects = () => items.filter((item) => item.type === "IMAGE" && ["CHARACTER", "PROP", "ATTACHMENT"].includes(item.layer) && !item.metadata?.[LIGHT_MARKER_KEY]);

async function refresh() {
  const [metadata, party, sceneItems, currentPlayerId, currentFogFilled] = await Promise.all([
    OBR.scene.getMetadata(),
    OBR.party.getPlayers(),
    OBR.scene.items.getItems(),
    OBR.player.getId(),
    OBR.scene.fog.getFilled(),
  ]);
  roomState = metadata[STATE_KEY] || { ambient: "bright", assignments: {}, lights: {}, walls: {} };
  roomState.ambient ||= "bright";
  roomState.assignments ||= {};
  roomState.lights ||= {};
  roomState.walls ||= {};
  roomState.gmReveal ||= {};
  gmPlayerId = currentPlayerId;
  fogFilled = currentFogFilled;
  players = party.filter((player) => player.role === "PLAYER");
  items = sceneItems;
  await syncWallGuides();
  await syncNativeVision({ [STATE_KEY]: roomState }, gmPlayerId, items);
  clearTimeout(visionResyncTimer);
  visionResyncTimer = setTimeout(async () => {
    if (!(await OBR.scene.isReady())) return;
    const [latestMetadata, latestItems] = await Promise.all([OBR.scene.getMetadata(), OBR.scene.items.getItems()]);
    await syncNativeVision(latestMetadata, gmPlayerId, latestItems).catch((error) => console.warn("Повторная синхронизация обзора не прошла", error));
  }, 250);
  render();
}

async function syncWallGuides() {
  const signature = JSON.stringify(Object.entries(roomState.walls || {}).map(([id, wall]) => [id, wall.kind, wall.open]));
  if (signature === wallGuideSignature) return;
  const localItems = await OBR.scene.local.getItems().catch(() => []);
  const oldGuides = localItems.filter((item) => item.metadata?.[WALL_GUIDE_KEY]);
  if (oldGuides.length) await OBR.scene.local.deleteItems(oldGuides.map((item) => item.id)).catch(() => {});
  const guides = Object.entries(roomState.walls || {}).map(([wallId, wall]) => {
    const points = wall.points || [wall.start, wall.end];
    return buildCurve()
      .name(wall.kind === "door" ? `Дверь ${wall.open ? "(открыта)" : "(закрыта)"}` : "Стена обзора")
      .points(points)
      .fillOpacity(0)
      .strokeColor(wall.kind === "door" ? (wall.open ? "#68d391" : "#e6a650") : "#d58acd")
      .strokeOpacity(0.72)
      .strokeWidth(3)
      .strokeDash(wall.kind === "door" && wall.open ? [8, 6] : [])
      .layer("DRAWING")
      .locked(false)
      .disableHit(false)
      .metadata({ [WALL_GUIDE_KEY]: true, wallId })
      .build();
  });
  if (guides.length) await OBR.scene.local.addItems(guides).catch((error) => console.warn("Не удалось показать линии стен мастеру", error));
  wallGuideSignature = signature;
}

function syncEditedWallGuides(localItems) {
  const edited = localItems.filter((item) => item.type === "CURVE" && item.metadata?.[WALL_GUIDE_KEY] && !item.metadata?.draft);
  const changedWalls = new Map();
  for (const guide of edited) {
    const wallId = guide.metadata.wallId;
    const wall = roomState.walls?.[wallId];
    if (!wall || !Array.isArray(guide.points) || guide.points.length < 2) continue;
    const worldPoints = guide.points.map((point) => MathM.decompose(MathM.multiply(MathM.fromItem(guide), MathM.fromPosition(point))).position);
    const previous = wall.points || [wall.start, wall.end];
    if (previous.length !== worldPoints.length || worldPoints.some((point, index) => Math.hypot(point.x - previous[index].x, point.y - previous[index].y) > 0.5)) changedWalls.set(wallId, worldPoints);
  }
  if (!changedWalls.size) return;
  clearTimeout(wallEditTimer);
  wallEditTimer = setTimeout(async () => {
    try {
      const metadata = await OBR.scene.getMetadata();
      const state = metadata[STATE_KEY] || { assignments: {}, lights: {}, walls: {} };
      state.walls ||= {};
      for (const [wallId, points] of changedWalls) {
        if (state.walls[wallId]) state.walls[wallId].points = points;
      }
      await OBR.scene.setMetadata({ [STATE_KEY]: state });
      roomState = state;
      await syncNativeVision({ [STATE_KEY]: state }, gmPlayerId, items);
    } catch (error) {
      console.warn("Не удалось сохранить положение стены", error);
    }
  }, 120);
}

async function persist() {
  await OBR.scene.setMetadata({ [STATE_KEY]: roomState });
  await syncWallGuides();
  render();
  OBR.notification.show("Настройки зрения сохранены для этой сцены.");
}

function render() {
  const tokens = characterTokens();
  const objects = lightObjects();
  const playerInstallUrl = extensionUrl("./manifest.json").href;
  const playerOptions = players.map((player) => `<option value="${esc(player.id)}">${esc(playerLabel(player))}${player.color ? ` · ${esc(player.color)}` : ""}</option>`).join("");
  const tokenOptions = tokens.map((token) => `<option value="${esc(token.id)}">${esc(nameOf(token))}</option>`).join("");
  const objectOptions = objects.map((item) => `<option value="${esc(item.id)}">${esc(nameOf(item))} · ${esc(item.layer)}</option>`).join("");
  const assignments = Object.entries(roomState.assignments).map(([tokenId, entry]) => {
    const token = tokens.find((item) => item.id === tokenId);
    const player = players.find((item) => item.id === entry.playerId);
    return `<article class="saved-row"><div class="row-title"><strong>${esc(token?.name || entry.tokenName || "Удалённый токен")}</strong><span>${esc(player ? playerLabel(player) : entry.playerName || "Игрок не в комнате")}</span></div><div class="row-meta">${entry.mode === "blind" ? "Ослеплён" : `Обычное зрение: ${Number(entry.brightCells ?? 12)} кл. · Тёмное зрение: ${Number(entry.darkvisionCells) || 0} кл.`}</div><div class="row-buttons"><button data-preview-assignment="${esc(tokenId)}">Проверить на себе</button><button data-edit-assignment="${esc(tokenId)}">Изменить</button><button class="danger" data-remove-assignment="${esc(tokenId)}">Отвязать</button></div></article>`;
  }).join("");
  const lights = Object.entries(roomState.lights).map(([itemId, entry]) => {
    const item = objects.find((candidate) => candidate.id === itemId);
    return `<article class="saved-row"><div class="row-title"><strong>💡 ${esc(item?.name || entry.name || "Удалённый источник")}</strong><span>${entry.marker ? "Источник на карте" : "Источник света"}</span></div><div class="row-meta">${entry.presetName ? `${esc(entry.presetName)} · ` : ""}Радиус: ${Math.max(Number(entry.dimCells) || 0, Number(entry.brightCells) || 0)} кл.</div><div class="row-buttons"><button data-edit-light="${esc(itemId)}">Изменить</button><button class="danger" data-remove-light="${esc(itemId)}">Убрать</button></div></article>`;
  }).join("");
  const walls = Object.entries(roomState.walls).map(([wallId, wall]) =>
    `<article class="saved-row"><div class="row-title"><strong>${wall.kind === "door" ? "🚪" : "🧱"} ${esc(wall.name || (wall.kind === "door" ? "Дверь" : "Стена"))}</strong><span>${wall.kind === "door" ? (wall.open ? "Открыта" : "Закрыта") : "Блокирует обзор"}</span></div><div class="row-buttons">${wall.kind === "door" ? `<button data-toggle-door="${esc(wallId)}">${wall.open ? "Закрыть" : "Открыть"}</button>` : ""}<button class="danger" data-remove-wall="${esc(wallId)}">Убрать</button></div></article>`
  ).join("");

  root.innerHTML = `<main class="panel">
    <header><div class="eyebrow">OWLBEAR RODEO · ОТДЕЛЬНОЕ РАСШИРЕНИЕ</div><h1>Личный обзор <span class="version-tag">v${extensionVersion}</span></h1><p>Каждый игрок видит обзор, рассчитанный для привязанного токена.</p></header>
    <section class="notice"><strong>Персональный обзор Owlbear</strong><span>Каждому игроку нужно добавить и включить расширение в Owlbear. Отправь им эту ссылку: <a href="${esc(playerInstallUrl)}" target="_blank" rel="noreferrer">${esc(playerInstallUrl)}</a></span><span>Свет и стены — нативные объекты Dynamic Fog; Owlbear сам привязывает их к токену и пересчитывает при движении и масштабировании.</span></section>
    <section class="section ambient-section"><div><strong>Fog of War для игроков</strong><p>Управление заливкой меняет сцену для всей комнаты. Для личного просмотра мастера используйте отдельную кнопку ниже.</p></div><button id="toggle-fog">${fogFilled ? "Убрать заливку тумана" : "Заполнить сцену туманом"}</button></section>
    <section class="section ambient-section"><div><strong>Вид мастера</strong><p>Показывает всю карту только у вас. Игроки продолжают видеть свои области через туман.</p></div><button id="toggle-gm-reveal">${roomState.gmReveal?.[gmPlayerId] ? "Вернуть туман мастеру" : "Показать всю карту мастеру"}</button></section>
    <section class="section ambient-section"><label>Освещение сцены<select id="ambient-select"><option value="bright" ${roomState.ambient === "bright" ? "selected" : ""}>Сцена освещена · обычное зрение</option><option value="dark" ${roomState.ambient === "dark" ? "selected" : ""}>Темнота · без тёмного зрения видны только источники света</option></select></label><button id="save-ambient">Сохранить освещение сцены</button></section>
    <section class="section"><div class="section-head"><div><h2>Токен и игрок</h2><p>Один игрок и один токен могут быть связаны только один раз.</p></div></div>
      <label>Игрок<select id="player-select"><option value="">Выбери игрока</option>${playerOptions}</select></label>
      <label>Токен на карте<select id="token-select"><option value="">Выбери токен персонажа</option>${tokenOptions}</select></label>
      <label>Режим зрения<select id="mode-select"><option value="limited">Ограниченный обзор</option><option value="blind">Ослеплён · экран закрыт</option></select></label>
      <label>Обычное зрение, клетки<input id="bright-range" type="number" min="0" max="200" value="12"></label>
      <label>Радиус тёмного зрения, клетки<input id="dark-range" type="number" min="0" max="200" value="0"></label>
      <button class="primary" id="save-assignment">Привязать / сохранить</button>
      <button id="preview-current">Посмотреть текущий обзор на себе</button>
      <p class="hint">Обычный и тёмный радиусы задаются в клетках карты. Включите туман сцены, затем выберите токен и нажмите предпросмотр. Owlbear раскрывает область тумана; серый оттенок тёмного зрения пока не задаётся.</p>
      <div class="saved-list">${assignments || `<div class="empty">Привязок пока нет.</div>`}</div>
    </section>
    <section class="section"><div class="section-head"><div><h2>Источники света</h2><p>Выбери токен или предмет, который несёт свет.</p></div></div>
      <label>Профиль для выбранного объекта<select id="light-preset"><option value="candle">Свеча · радиус 2 кл.</option><option value="torch">Факел · радиус 8 кл.</option><option value="lantern">Фонарь · радиус 12 кл.</option></select></label>
      <label>Уже есть картинка свечи/фонаря? Выберите её<select id="light-select"><option value="">Выбери объект</option>${objectOptions}</select></label>
      <label>Радиус открытия тумана, клеток<input id="light-dim" type="number" min="0" max="200" value="8"></label>
      <button class="primary" id="save-light">Назначить профиль выбранному объекту</button>
      <p class="hint">Для готового Prop-фонаря можно задать имя <code>lantern</code> или <code>фонарь</code>; для факела — <code>torch</code> / <code>факел</code>; для свечи — <code>candle</code> / <code>свеча</code>. Эти имена автоматически задают профиль. Owlbear Dynamic Fog использует внешний радиус как предел открытия тумана.</p>
      <div class="saved-list">${lights || `<div class="empty">Источников света пока нет.</div>`}</div>
    </section>
    <section class="section"><div class="section-head"><div><h2>Стены и двери</h2><p>Один штрих мышью на каждый участок стены или двери.</p></div></div>
      <div class="two-fields"><button id="draw-wall">Нарисовать стену</button><button id="draw-door">Поставить дверь</button></div>
      <p class="hint">Выбери стену или дверь, затем зажми кнопку мыши и проведи по краю. Один штрих может включать повороты. Закрытая дверь блокирует обзор, открытая убирает преграду.</p>
      <div class="saved-list">${walls || `<div class="empty">Стены пока не заданы.</div>`}</div>
    </section>
    <footer>Настройки хранятся в метаданных текущей сцены. Участники должны открыть комнату с включённым расширением.</footer>
  </main>`;

  root.querySelector("#save-assignment").onclick = async () => {
    const playerId = root.querySelector("#player-select").value;
    const tokenId = root.querySelector("#token-select").value;
    if (!playerId || !tokenId) return OBR.notification.show("Выбери и игрока, и токен.");
    const conflict = Object.entries(roomState.assignments).find(([otherToken, entry]) => otherToken !== tokenId && entry.playerId === playerId);
    if (conflict) return OBR.notification.show("Этот игрок или токен уже привязан. Сначала отвяжи текущую связь.");
    const token = tokens.find((item) => item.id === tokenId);
    const player = players.find((item) => item.id === playerId);
    roomState.assignments[tokenId] = {
      tokenId,
      tokenName: nameOf(token),
      playerId,
      playerName: player ? playerLabel(player) : "Игрок",
      mode: root.querySelector("#mode-select").value,
      brightCells: clamp(root.querySelector("#bright-range").value),
      darkvisionCells: clamp(root.querySelector("#dark-range").value),
    };
    await persist();
  };
  root.querySelector("#save-ambient").onclick = async () => { roomState.ambient = root.querySelector("#ambient-select").value; await persist(); };
  root.querySelector("#toggle-fog").onclick = async () => {
    fogFilled = !fogFilled;
    await OBR.scene.fog.setFilled(fogFilled);
    render();
    OBR.notification.show(fogFilled ? "Туман сцены заполнен для комнаты." : "Общая заливка тумана снята для комнаты.");
  };
  root.querySelector("#toggle-gm-reveal").onclick = async () => {
    roomState.gmReveal ||= {};
    roomState.gmReveal[gmPlayerId] = !roomState.gmReveal[gmPlayerId];
    await persist();
    await syncNativeVision({ [STATE_KEY]: roomState }, gmPlayerId, items);
    OBR.notification.show(roomState.gmReveal[gmPlayerId] ? "Полная карта показана только мастеру." : "Локальный обзор мастера отключён.");
  };
  root.querySelector("#save-light").onclick = async () => {
    const itemId = root.querySelector("#light-select").value;
    if (!itemId) return OBR.notification.show("Выбери объект карты.");
    const item = objects.find((candidate) => candidate.id === itemId);
    const presetId = root.querySelector("#light-preset").value;
    const preset = LIGHT_PRESETS[presetId];
    roomState.lights[itemId] = { name: nameOf(item), brightCells: 0, dimCells: clamp(root.querySelector("#light-dim").value), tint: false, position: item?.position || undefined, presetName: preset?.name || "" };
    await persist();
  };
  root.querySelector("#light-preset").onchange = (event) => {
    const preset = LIGHT_PRESETS[event.target.value];
    root.querySelector("#light-dim").value = preset.dimCells;
  };
  root.querySelector("#light-preset").dispatchEvent(new Event("change"));
  const startWallDrawing = async (kind) => {
    await OBR.tool.setMetadata(`${EXTENSION_ID}/gm-tool`, { [WALL_KIND_KEY]: kind });
    await OBR.tool.activateTool(`${EXTENSION_ID}/gm-tool`);
    await OBR.tool.activateMode(`${EXTENSION_ID}/gm-tool`, WALL_MODE_ID);
    await OBR.popover.close(`${EXTENSION_ID}/manager`);
    OBR.notification.show(`Зажмите кнопку мыши и проведите одним штрихом по ${kind === "door" ? "дверному проёму" : "стене"}.`);
  };
  root.querySelector("#draw-wall").onclick = () => startWallDrawing("wall");
  root.querySelector("#draw-door").onclick = () => startWallDrawing("door");
  root.querySelector("#preview-current").onclick = async () => {
    const tokenId = root.querySelector("#token-select").value;
    if (!tokenId) return OBR.notification.show("Для предпросмотра выберите токен персонажа на карте.");
    const url = extensionUrl("./viewer.html");
    url.searchParams.set("previewToken", tokenId);
    url.searchParams.set("previewMode", root.querySelector("#mode-select").value);
    url.searchParams.set("previewBright", String(clamp(root.querySelector("#bright-range").value)));
    url.searchParams.set("previewDark", String(clamp(root.querySelector("#dark-range").value)));
    url.searchParams.set("previewAmbient", root.querySelector("#ambient-select").value);
    await OBR.modal.close(PREVIEW_MODAL_ID).catch(() => {});
    await OBR.tool.setMetadata(`${EXTENSION_ID}/gm-tool`, { [PREVIEW_ACTIVE_KEY]: true });
    await OBR.popover.close(`${EXTENSION_ID}/manager`);
    await OBR.modal.open({ id: PREVIEW_MODAL_ID, url: url.href, fullScreen: true, hideBackdrop: true, hidePaper: true });
  };
  root.querySelectorAll("[data-preview-assignment]").forEach((button) => button.onclick = async () => {
    const entry = roomState.assignments[button.dataset.previewAssignment];
    const url = extensionUrl("./viewer.html");
    url.searchParams.set("previewPlayer", entry.playerId);
    await OBR.modal.close(PREVIEW_MODAL_ID).catch(() => {});
    await OBR.tool.setMetadata(`${EXTENSION_ID}/gm-tool`, { [PREVIEW_ACTIVE_KEY]: true });
    await OBR.popover.close(`${EXTENSION_ID}/manager`);
    await OBR.modal.open({ id: PREVIEW_MODAL_ID, url: url.href, fullScreen: true, hideBackdrop: true, hidePaper: true });
  });
  root.querySelectorAll("[data-remove-assignment]").forEach((button) => button.onclick = async () => { delete roomState.assignments[button.dataset.removeAssignment]; await persist(); });
  root.querySelectorAll("[data-remove-light]").forEach((button) => button.onclick = async () => {
    const itemId = button.dataset.removeLight;
    if (roomState.lights[itemId]?.marker) await OBR.scene.items.deleteItems([itemId]);
    delete roomState.lights[itemId];
    await persist();
  });
  root.querySelectorAll("[data-toggle-door]").forEach((button) => button.onclick = async () => {
    const door = roomState.walls[button.dataset.toggleDoor];
    if (!door) return;
    door.open = !door.open;
    await persist();
  });
  root.querySelectorAll("[data-remove-wall]").forEach((button) => button.onclick = async () => {
    delete roomState.walls[button.dataset.removeWall];
    await persist();
  });
  root.querySelectorAll("[data-edit-assignment]").forEach((button) => button.onclick = () => {
    const entry = roomState.assignments[button.dataset.editAssignment];
    root.querySelector("#token-select").value = button.dataset.editAssignment;
    root.querySelector("#player-select").value = entry.playerId;
    root.querySelector("#mode-select").value = entry.mode;
    root.querySelector("#dark-range").value = entry.darkvisionCells;
    root.querySelector("#bright-range").value = entry.brightCells ?? 12;
    root.querySelector("#save-assignment").scrollIntoView({ behavior: "smooth", block: "center" });
  });
  root.querySelectorAll("[data-edit-light]").forEach((button) => button.onclick = () => {
    const entry = roomState.lights[button.dataset.editLight];
    root.querySelector("#light-select").value = button.dataset.editLight;
    root.querySelector("#light-dim").value = Math.max(Number(entry.brightCells) || 0, Number(entry.dimCells) || 0);
  });
}

function clamp(value) { return Math.max(0, Math.min(200, Number.parseInt(value, 10) || 0)); }

OBR.onReady(async () => {
  if (await OBR.player.getRole() !== "GM") {
    root.innerHTML = `<main class="panel"><h1>Личный обзор</h1><p>Настройка зрения доступна только мастеру.</p></main>`;
    return;
  }
  await refresh();
  OBR.scene.items.onChange(refresh);
  OBR.party.onChange(refresh);
  OBR.scene.local.onChange(syncEditedWallGuides);
  OBR.scene.fog.onChange((fog) => { fogFilled = fog.filled; render(); });
  OBR.scene.onMetadataChange(refresh);
});

import OBR from "@owlbear-rodeo/sdk";
import "./style.css";
import { GIF, attachGif, showGif } from "./gif.js";
import { version as extensionVersion } from "../package.json";
import { clips } from "./clips.js";
import { SOUNDS } from "./sound.js";
import { sceneState, isPortal } from "./geometry.js";
import { wallStyle } from "./overlays.js";

const EXTENSION_ID = "ru.codex.personal-vision";
const STATE_KEY = `${EXTENSION_ID}/state`;
const command = (action, data = {}) => OBR.broadcast.sendMessage(`${EXTENSION_ID}/command`, { action, ...data }, { destination: "LOCAL" });
const LIGHT_MARKER_KEY = `${EXTENSION_ID}/light-marker`;
const root = document.querySelector("#app");
const extensionUrl = (path) => {
  const url = new URL(path, location.href);
  url.searchParams.set("v", extensionVersion);
  return url;
};
let roomState = { assignments: {}, lights: {}, walls: {} };
let players = [];
let items = [];
let gmPlayerId = null;
let sounds = {};
let revision = 0;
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
  const request = ++revision;
  const [metadata, party, sceneItems, currentPlayerId, currentFogFilled] = await Promise.all([
    OBR.scene.getMetadata(),
    OBR.party.getPlayers(),
    OBR.scene.items.getItems(),
    OBR.player.getId(),
    OBR.scene.fog.getFilled(),
  ]);
  if (request !== revision) return;
  sounds = metadata[SOUNDS] || {};
  roomState = sceneState(metadata[STATE_KEY], sceneItems, metadata);
  roomState.ambient = metadata[EXTENSION_ID + "/ambient"]?.mode || roomState.ambient || "bright";
  roomState.assignments ||= {};
  roomState.lights ||= {};
  roomState.walls ||= {};
  roomState.gmReveal ||= {};
  gmPlayerId = currentPlayerId;
  fogFilled = currentFogFilled;
  players = party.filter((player) => player.role === "PLAYER");
  items = sceneItems;
  render();
}

function persist(field, id, value) {
  return command("save", { field, id, value });
}

function render() {
  const previous = [...root.querySelectorAll("input,select")].map(el => [el.id, el.value]);
  const tokens = characterTokens();
  const objects = lightObjects();
  const playerInstallUrl = extensionUrl("./manifest.json").href;
  const playerOptions = players.map((player) => `<option value="${esc(player.id)}">${esc(playerLabel(player))}${player.color ? ` · ${esc(player.color)}` : ""}</option>`).join("");
  const tokenOptions = tokens.map((token) => `<option value="${esc(token.id)}">${esc(nameOf(token))}</option>`).join("");
  const objectOptions = objects.map((item) => `<option value="${esc(item.id)}">${esc(nameOf(item))} · ${esc(item.layer)}</option>`).join("");
  const assignments = Object.entries(roomState.assignments).map(([tokenId, entry]) => {
    const token = tokens.find((item) => item.id === tokenId);
    const player = players.find((item) => item.id === entry.playerId);
    const client = player?.metadata?.[EXTENSION_ID + "/client-status"];
    const status = !player ? "Игрок вне комнаты" : !client ? "Нет подтверждения от расширения игрока" :
      !client.ok ? "Ошибка применения обзора у игрока" : client.tokenId !== tokenId ? "Ожидается привязка на стороне игрока" :
      `Клиент v${esc(client.version)} · преград: ${Number(client.walls)} · кнопок проёмов: ${Number(client.portals)}`;
    return `<article class="saved-row"><div class="row-title"><strong>${esc(token?.name || entry.tokenName || "Удалённый токен")}</strong><span>${esc(player ? playerLabel(player) : entry.playerName || "Игрок не в комнате")}</span></div><div class="row-meta">${status}</div><div class="row-meta">${entry.mode === "blind" ? "Ослеплён" : `Обычное зрение: ${Number(entry.brightCells ?? 12)} кл. · Тёмное зрение: ${Number(entry.darkvisionCells) || 0} кл.`}</div><div class="row-buttons"><button data-quick="${esc(tokenId)}">Обзор · 5 с</button><button data-preview-assignment="${esc(tokenId)}">Проверить на себе</button><button data-edit-assignment="${esc(tokenId)}">Изменить</button><button class="danger" data-remove-assignment="${esc(tokenId)}">Отвязать</button></div></article>`;
  }).join("");
  const lights = Object.entries(roomState.lights).map(([itemId, entry]) => {
    const item = objects.find((candidate) => candidate.id === itemId);
    return `<article class="saved-row"><div class="row-title"><strong>💡 ${esc(item?.name || entry.name || "Удалённый источник")}</strong><span>${entry.marker ? "Источник на карте" : "Источник света"}</span></div><div class="row-meta">${entry.presetName ? `${esc(entry.presetName)} · ` : ""}Радиус: ${Math.max(Number(entry.dimCells) || 0, Number(entry.brightCells) || 0)} кл.</div><div class="row-buttons"><button data-edit-light="${esc(itemId)}">Изменить</button><button class="danger" data-remove-light="${esc(itemId)}">Убрать</button></div></article>`;
  }).join("");
  const walls = Object.entries(roomState.walls).map(([wallId, wall]) =>
    `<article class="saved-row"><div class="row-title"><strong style="color:${wallStyle(wall).color}">${wallStyle(wall).name}</strong><span>${wall.kind === "window" && wall.open ? "Видно, проход закрыт" : wall.kind === "door" && wall.open ? "Проход свободен" : "Проход и обзор закрыты"}</span></div><div class="row-buttons">${isPortal(wall) ? `<button data-toggle-door="${esc(wallId)}">${wall.open ? "Закрыть" : "Открыть"}</button>` : ""}<button class="danger" data-remove-wall="${esc(wallId)}">Убрать</button></div></article>`
  ).join("");
  const traces = Object.entries(sounds).sort((a,b) => b[1].time - a[1].time).map(([id, sound]) =>
    `<article class="saved-row"><div class="row-title"><strong>🔊 ${esc(items.find(item => item.id === sound.sourceId)?.name || sound.name || (sound.sourceId ? "Источник звука" : "Точка на карте"))}</strong><span>${new Date(sound.time).toLocaleTimeString("ru-RU")}</span></div>
      <div class="row-meta">Радиус ${sound.radius} кл. · ${sound.continuous ? "Постоянный источник" : "При сигнале услышали: " + sound.heard.length}</div>
      <div class="row-buttons"><button class="danger" data-remove-sound="${esc(id)}">${sound.continuous ? "Остановить" : "Убрать след"}</button></div></article>`
  ).join("");

  root.innerHTML = `<main class="panel">
    <header><div class="eyebrow">OWLBEAR RODEO · ОТДЕЛЬНОЕ РАСШИРЕНИЕ</div><h1>Личный обзор <span class="version-tag">v${extensionVersion}</span></h1><p>Каждый игрок видит обзор, рассчитанный для привязанного токена.</p></header>
    <section class="notice"><strong>Персональный обзор Owlbear</strong><span>Каждому игроку нужно добавить и включить расширение в Owlbear. Отправь им эту ссылку: <a href="${esc(playerInstallUrl)}" target="_blank" rel="noreferrer">${esc(playerInstallUrl)}</a></span><span>Свет и стены — нативные объекты Dynamic Fog; Owlbear сам привязывает их к токену и пересчитывает при движении и масштабировании.</span></section>
    <section class="section ambient-section"><div><strong>Fog of War для игроков</strong><p>Управление заливкой меняет сцену для всей комнаты. Для личного просмотра мастера используйте отдельную кнопку ниже.</p></div><button id="toggle-fog">${fogFilled ? "Убрать заливку тумана" : "Заполнить сцену туманом"}</button></section>
    <section class="section ambient-section"><div><strong>Вид мастера</strong><p>Показывает всю карту только у вас. Игроки продолжают видеть свои области через туман.</p></div><button id="toggle-gm-reveal">${roomState.gmReveal?.[gmPlayerId] ? "Вернуть туман мастеру" : "Показать всю карту мастеру"}</button></section>
    <section class="section ambient-section"><label>Освещение сцены<select id="ambient-select"><option value="bright" ${roomState.ambient === "bright" ? "selected" : ""}>Сцена освещена · обычное зрение</option><option value="dark" ${roomState.ambient === "dark" ? "selected" : ""}>Темнота · без тёмного зрения видны только источники света</option>${[1,5,10].map(n => `<option value="blink${n}" ${roomState.ambient === "blink"+n ? "selected" : ""}>Мигание сцены · ${n} с света / ${n} с темноты</option>`).join("")}</select></label><button id="save-ambient">Сохранить освещение сцены</button></section>
    <section class="section"><div class="section-head"><div><h2>Токен и игрок</h2><p>Один игрок и один токен могут быть связаны только один раз.</p></div></div>
      <label>Игрок<select id="player-select"><option value="">Выбери игрока</option>${playerOptions}</select></label>
      <label>Токен на карте<select id="token-select"><option value="">Выбери токен персонажа</option>${tokenOptions}</select></label>
      <div class="two-fields"><button id="attach-gif">Прикрепить GIF</button><button id="show-gif">Показать GIF всем · 12 с</button></div>
      <input id="gif-file" type="file" accept="image/gif,.gif" hidden><span class="hint" id="gif-name"></span>
      <label>Режим зрения<select id="mode-select"><option value="limited">Ограниченный обзор</option><option value="blind">Ослеплён · экран закрыт</option></select></label>
      <label>Обычное зрение, клетки<input id="bright-range" type="number" min="0" max="200" value="12"></label>
      <label>Радиус тёмного зрения, клетки<input id="dark-range" type="number" min="0" max="200" value="0"></label>
      <button class="primary" id="save-assignment">Привязать / сохранить</button>
      <div class="two-fields"><button id="quick-current">Быстрый обзор · 5 с</button><button id="preview-current">Посмотреть на себе</button></div>
      <p class="hint">Быстрый обзор на пять секунд подсветит область вокруг токена только вам. Полный просмотр покажет туман игрока.</p>
      <p class="hint">Обычный и тёмный радиусы задаются в клетках карты. Включите туман сцены, затем выберите токен и нажмите предпросмотр. В темноте область тёмного зрения приглушена. Рядом со свечой или фонарём карта светлее.</p>
      <div class="saved-list">${assignments || `<div class="empty">Привязок пока нет.</div>`}</div>
    </section>
    <section class="section"><div class="section-head"><div><h2>Источники света</h2><p>Выбери токен или предмет, который несёт свет.</p></div></div>
      <label>Профиль для выбранного объекта<select id="light-preset"><option value="candle">Свеча · радиус 2 кл.</option><option value="torch">Факел · радиус 8 кл.</option><option value="lantern">Фонарь · радиус 12 кл.</option></select></label>
      <label>Уже есть картинка свечи/фонаря? Выберите её<select id="light-select"><option value="">Выбери объект</option>${objectOptions}</select></label>
      <label>Радиус открытия тумана, клеток<input id="light-dim" type="number" min="0" max="200" value="8"></label>
      <label>Режим света<select id="light-blink"><option value="0">Постоянный</option><option value="1">1 с света / 1 с темноты</option><option value="5">5 с света / 5 с темноты</option><option value="10">10 с света / 10 с темноты</option></select></label>
      <button class="primary" id="save-light">Назначить профиль выбранному объекту</button>
      <p class="hint">Для готового Prop-фонаря можно задать имя <code>lantern</code> или <code>фонарь</code>; для факела — <code>torch</code> / <code>факел</code>; для свечи — <code>candle</code> / <code>свеча</code>. Эти имена автоматически задают профиль. Owlbear Dynamic Fog использует внешний радиус как предел открытия тумана.</p>
      <div class="saved-list">${lights || `<div class="empty">Источников света пока нет.</div>`}</div>
    </section>
    <section class="section"><div class="section-head"><div><h2>Звуки</h2><p>Волны расходятся от источника и исчезают через три секунды. Звук проходит сквозь стены. Его услышат и ослеплённые персонажи.</p></div></div>
      <label>Режим<select id="sound-mode"><option value="once">Разовый сигнал</option><option value="loop">Постоянный · следует за токеном</option></select></label>
      <label>Запись<select id="sound-clip">${Object.entries(clips).map(([id,[label]]) => `<option value="${id}">${label}</option>`).join("")}<option value="url">Своя запись по ссылке</option></select></label>
      <label id="sound-url-label">Прямая HTTPS-ссылка на MP3, WAV или OGG<input id="sound-url" type="url"></label>
      <label>Источник<select id="sound-source"><option value="">Выбери существо или предмет</option>${objectOptions}</select></label>
      <label>Радиус слышимости, клетки<input id="sound-radius" type="number" min="1" max="200" value="8"></label>
      <div class="two-fields"><button class="primary" id="emit-sound">Издать звук</button><button id="sound-point">Указать точку на карте</button></div>
      <p class="hint">Значок останется на месте сигнала у тех, кто был в радиусе. В меню токена есть быстрый сигнал на 8 клеток.</p>
      <div class="saved-list">${traces || '<div class="empty">На карте нет следов звука</div>'}</div>
      ${traces ? '<button id="clear-sounds" class="danger">Убрать все следы</button>' : ""}
    </section>
    <section class="section"><div class="section-head"><div><h2>Стены, двери и окна</h2><p>Проведи стену кистью. Дверь или окно рисуй от края до края проёма вдоль стены.</p></div></div>
      <div class="three-fields"><button id="draw-wall">Стена</button><button id="draw-door">Дверь</button><button id="draw-window">Окно</button></div>
      <p class="hint">Нажми на значок двери или окна у проёма. Створка на значке покажет новое положение. Через открытое окно видно, но пройти нельзя. Для игроков доступен инструмент с дверью.</p>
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
    const assignment = {
      tokenId,
      tokenName: nameOf(token),
      playerId,
      playerName: player ? playerLabel(player) : "Игрок",
      mode: root.querySelector("#mode-select").value,
      brightCells: clamp(root.querySelector("#bright-range").value),
      darkvisionCells: clamp(root.querySelector("#dark-range").value),
    };
    await persist("assignments", tokenId, assignment);
  };
  root.querySelector("#save-ambient").onclick = async () => {
    const mode = root.querySelector("#ambient-select").value;
    try {
      await OBR.scene.setMetadata({ [EXTENSION_ID + "/ambient"]: { mode, start: Date.now() } });
      await OBR.broadcast.sendMessage(EXTENSION_ID + "/ambient-refresh", {}, { destination: "ALL" });
      OBR.notification.show("Освещение сцены сохранено.");
    } catch (error) { OBR.notification.show("Ошибка сохранения освещения: " + error.message, "ERROR"); }
  };
  root.querySelector("#toggle-fog").onclick = async () => {
    fogFilled = !fogFilled;
    await OBR.scene.fog.setFilled(fogFilled);
    render();
    OBR.notification.show(fogFilled ? "Туман сцены заполнен для комнаты." : "Общая заливка тумана снята для комнаты.");
  };
  root.querySelector("#toggle-gm-reveal").onclick = async () => {
    const reveal = !roomState.gmReveal[gmPlayerId];
    await persist("gmReveal", gmPlayerId, reveal);
    OBR.notification.show(reveal ? "Полная карта показана только мастеру." : "Локальный обзор мастера отключён.");
  };
  root.querySelector("#save-light").onclick = async () => {
    const itemId = root.querySelector("#light-select").value;
    if (!itemId) return OBR.notification.show("Выбери объект карты.");
    const item = objects.find((candidate) => candidate.id === itemId);
    const presetId = root.querySelector("#light-preset").value;
    const preset = LIGHT_PRESETS[presetId];
    const light = { name: nameOf(item), brightCells: Math.round(clamp(root.querySelector("#light-dim").value) * preset.brightCells / preset.dimCells), dimCells: clamp(root.querySelector("#light-dim").value), tint: false, position: item?.position || undefined, presetName: preset?.name || "" };
    light.presetId = presetId;
    light.blinkSeconds = Number(root.querySelector("#light-blink").value);
    if (light.blinkSeconds) light.blinkStart = Date.now();
    await persist("lights", itemId, light);
  };
  const radius = () => Math.max(1, clamp(root.querySelector("#sound-radius").value));
  const audioOptions = () => {
    const continuous = root.querySelector("#sound-mode").value === "loop";
    const custom = root.querySelector("#sound-clip").value === "url";
    const url = root.querySelector("#sound-url").value.trim();
    if (custom && !/^https:\/\/[^\s]+$/i.test(url)) {
      OBR.notification.show("Введите прямую HTTPS-ссылку на запись.", "WARNING");
      return null;
    }
    return { continuous, clip: custom ? url : root.querySelector("#sound-clip").value, radiusCells: radius() };
  };
  const updateSoundForm = () => {
    const loop = root.querySelector("#sound-mode").value === "loop";
    root.querySelector("#sound-point").disabled = loop;
    root.querySelector("#emit-sound").textContent = loop ? "Включить на токене" : "Издать звук";
    root.querySelector("#sound-url-label").hidden = root.querySelector("#sound-clip").value !== "url";
  };
  root.querySelector("#sound-mode").onchange = root.querySelector("#sound-clip").onchange = updateSoundForm;
  root.querySelector("#emit-sound").onclick = () => {
    const sourceId = root.querySelector("#sound-source").value;
    if (!sourceId) return OBR.notification.show("Выбери источник звука или укажи точку на карте.");
    const options = audioOptions();
    if (options) return command("emit", { sourceId, ...options });
  };
  root.querySelector("#sound-point").onclick = () => { const options = audioOptions(); if (options) return command("point", options); };
  root.querySelector("#clear-sounds")?.addEventListener("click", () => command("remove"));
  root.querySelectorAll("[data-remove-sound]").forEach(button => button.onclick = () => command("remove", { id: button.dataset.removeSound }));
  root.querySelectorAll("[data-quick]").forEach(button => button.onclick = () => command("quick", { tokenId: button.dataset.quick }));
  root.querySelector("#quick-current").onclick = () => {
    const tokenId = root.querySelector("#token-select").value;
    if (!tokenId) return OBR.notification.show("Выбери токен для быстрого обзора.");
    return command("quick", { tokenId, ambient: root.querySelector("#ambient-select").value, assignment: {
      tokenId, mode: root.querySelector("#mode-select").value,
      brightCells: clamp(root.querySelector("#bright-range").value),
      darkvisionCells: clamp(root.querySelector("#dark-range").value),
    } });
  };
  root.querySelector("#light-preset").onchange = (event) => {
    const preset = LIGHT_PRESETS[event.target.value];
    root.querySelector("#light-dim").value = preset.dimCells;
  };
  root.querySelector("#light-preset").dispatchEvent(new Event("change"));
  for (const [id, value] of previous) {
    const field = root.querySelector("#" + id);
    if (field && field.type !== "file" && (field.tagName === "INPUT" || [...field.options].some(o => o.value === value))) field.value = value;
  }
  updateSoundForm();
  const selectToken = root.querySelector("#token-select");
  const fileInput = root.querySelector("#gif-file");
  const updateGif = () => {
    const media = tokens.find(token => token.id === selectToken.value)?.metadata?.[GIF];
    root.querySelector("#gif-name").textContent = media?.name || "";
    root.querySelector("#attach-gif").disabled = !selectToken.value;
    root.querySelector("#show-gif").disabled = !media;
  };
  selectToken.addEventListener("change", updateGif);
  updateGif();
  root.querySelector("#attach-gif").onclick = () => fileInput.click();
  const report = error => OBR.notification.show(error.message || "Ошибка показа GIF", "ERROR");
  fileInput.onchange = () => {
    if (fileInput.files[0]) attachGif(selectToken.value, fileInput.files[0]).catch(report);
  };
  root.querySelector("#show-gif").onclick = () => showGif(selectToken.value).catch(report);
  const startWallDrawing = kind => command("draw", { kind });
  root.querySelector("#draw-window").onclick = () => startWallDrawing("window");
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
    await command("preview", { search: url.search });
  };
  root.querySelectorAll("[data-preview-assignment]").forEach((button) => button.onclick = async () => {
    const entry = roomState.assignments[button.dataset.previewAssignment];
    const url = extensionUrl("./viewer.html");
    url.searchParams.set("previewPlayer", entry.playerId);
    await command("preview", { search: url.search });
  });
  root.querySelectorAll("[data-remove-assignment]").forEach((button) => button.onclick = () => persist("assignments", button.dataset.removeAssignment, null));
  root.querySelectorAll("[data-remove-light]").forEach((button) => button.onclick = async () => {
    const itemId = button.dataset.removeLight;
    if (roomState.lights[itemId]?.marker) await OBR.scene.items.deleteItems([itemId]);
    await persist("lights", itemId, null);
  });
  root.querySelectorAll("[data-toggle-door]").forEach((button) => button.onclick = async () => {
    const door = roomState.walls[button.dataset.toggleDoor];
    if (!door) return;
    await command("toggle", { id: button.dataset.toggleDoor, open: !door.open });
  });
  root.querySelectorAll("[data-remove-wall]").forEach((button) => button.onclick = async () => {
    await persist("walls", button.dataset.removeWall, null);
  });
  root.querySelectorAll("[data-edit-assignment]").forEach((button) => button.onclick = () => {
    const entry = roomState.assignments[button.dataset.editAssignment];
    selectToken.value = button.dataset.editAssignment;
    updateGif();
    root.querySelector("#player-select").value = entry.playerId;
    root.querySelector("#mode-select").value = entry.mode;
    root.querySelector("#dark-range").value = entry.darkvisionCells;
    root.querySelector("#bright-range").value = entry.brightCells ?? 12;
    root.querySelector("#save-assignment").scrollIntoView({ behavior: "smooth", block: "center" });
  });
  root.querySelectorAll("[data-edit-light]").forEach((button) => button.onclick = () => {
    const entry = roomState.lights[button.dataset.editLight];
    root.querySelector("#light-select").value = button.dataset.editLight;
    const presetId = entry.presetId || Object.keys(LIGHT_PRESETS).find(id => LIGHT_PRESETS[id].name === entry.presetName);
    if (presetId) root.querySelector("#light-preset").value = presetId;
    root.querySelector("#light-blink").value = String(entry.blinkSeconds || 0);
    root.querySelector("#light-dim").value = Math.max(Number(entry.brightCells) || 0, Number(entry.dimCells) || 0);
  });
}

function clamp(value) { return Math.max(0, Math.min(200, Number.parseInt(value, 10) || 0)); }

function loading(message) {
  root.innerHTML = `<main class="panel"><h1>Личный обзор</h1><p>${esc(message)}</p><button id="reload">Обновить панель</button></main>`;
  root.querySelector("#reload").onclick = () => location.reload();
}
loading("Подключаемся к сцене…");
OBR.onReady(async () => {
  if (await OBR.player.getRole() !== "GM") {
    root.innerHTML = `<main class="panel"><h1>Личный обзор</h1><p>Настройка зрения доступна только мастеру.</p></main>`;
    return;
  }
  let listSignature;
  OBR.scene.items.onChange(sceneItems => {
    items = sceneItems;
    const signature = JSON.stringify(sceneItems.map(i => [i.id, i.name, i.layer,
      i.metadata?.[GIF], i.metadata?.[LIGHT_MARKER_KEY]]));
    if (signature !== listSignature) { listSignature = signature; refresh(); }
  });
  OBR.party.onChange(refresh);
  OBR.scene.fog.onChange((fog) => { fogFilled = fog.filled; render(); });
  OBR.scene.onMetadataChange(refresh);
  OBR.scene.onReadyChange(ready => { if (ready) refresh(); });
  await refresh().catch(() => loading("Не удалось открыть сцену. Открой карту и обнови панель."));
});

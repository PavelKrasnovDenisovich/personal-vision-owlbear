import OBR, { buildCurve, buildLabel } from "@owlbear-rodeo/sdk";
import { stableId } from "./native-vision.js";

export const SOUNDS = "ru.codex.personal-vision/sounds";
const MARK = "ru.codex.personal-vision/sound-marker";

export async function emitSound(state, { sourceId, point, radiusCells, continuous = false, clip = "steps" }) {
  const [items, dpi, metadata] = await Promise.all([
    OBR.scene.items.getItems(), OBR.scene.grid.getDpi(), OBR.scene.getMetadata(),
  ]);
  const source = items.find(item => item.id === sourceId);
  const position = sourceId ? source?.position : point;
  if (!Number.isFinite(position?.x) || !Number.isFinite(position?.y)) {
    return OBR.notification.show("Источник звука не найден.", "WARNING");
  }
  if (continuous && !source) return OBR.notification.show("Выберите токен для постоянного звука.");
  const radius = Math.max(1, Math.min(200, Number(radiusCells) || 8));
  const heard = Object.values(state.assignments || {}).filter(entry => {
    const listener = items.find(item => item.id === entry.tokenId)?.position;
    return listener && Math.hypot(listener.x - position.x, listener.y - position.y) <= radius * dpi;
  }).map(entry => entry.playerId);
  const sound = { continuous, clip, sourceId: sourceId || null, hidden: source?.visible === false, position: { ...position }, radius, heard, time: Date.now() };
  await OBR.scene.setMetadata({ [SOUNDS]: { ...metadata[SOUNDS], [continuous ? "loop-" + sourceId : crypto.randomUUID()]: sound } });
  OBR.notification.show(heard.length ? "Звук отмечен. Персонажей в радиусе — " + heard.length : "Звук отмечен. В радиусе нет привязанных персонажей.");
}

// A hidden source is absent from some players' item snapshots. Mirror only
// its audible position so those players can still receive nearby pulses.
export async function syncHiddenSources(sounds, items) {
  const sources = new Map(items.map(item => [item.id, item]));
  let changed = false;
  const next = { ...sounds };
  for (const [id, sound] of Object.entries(next)) {
    if (!sound.continuous) continue;
    const source = sources.get(sound.sourceId);
    if (!source) {
      delete next[id];
      changed = true;
      continue;
    }
    const hidden = source.visible === false;
    if (Boolean(sound.hidden) !== hidden || (hidden && (sound.position.x !== source.position.x || sound.position.y !== source.position.y))) {
      next[id] = { ...sound, hidden, position: source.position };
      changed = true;
    }
  }
  if (changed) await OBR.scene.setMetadata({ [SOUNDS]: next });
}

const channel = "ru.codex.personal-vision/audio-player";
const badgeKey = channel + "/badge";
export const soundBadges = new Map();
let currentAudio = {};
let focused = null;
let panelActive = false;
let opening = false;
let hidden = new Set();
let badgeQueue = Promise.resolve();
let badgeDpi = 70;

function syncBadges() {
  const update = badgeQueue.then(async () => {
    const wanted = new Map();
    for (const [id,s] of Object.entries(currentAudio)) {
      if (hidden.has(s.source) || (!s.continuous && Date.now()-s.time >= 3000)) continue;
      const key = stableId(badgeKey + s.source);
      const position = { x:s.position.x + badgeDpi * 0.4, y:s.position.y - badgeDpi * 0.4 };
      wanted.set(key, buildLabel().id(key).name("Настроить звук").position(position)
        .plainText("♪").fontSize(16).padding(4).backgroundColor("#184957").fillColor("#ffffff")
        .layer("POPOVER").locked(false).disableHit(false).metadata({ [badgeKey]: s.source }).build());
    }
    const existing = await OBR.scene.local.getItems(i => i.metadata?.[badgeKey]);
    const old = new Set(existing.map(i => i.id));
    const remove = existing.filter(i => !wanted.has(i.id)).map(i => i.id);
    if (remove.length) await OBR.scene.local.deleteItems(remove);
    const add = [...wanted.values()].filter(i => !old.has(i.id));
    if (add.length) await OBR.scene.local.addItems(add);
    const moved = existing.filter(i => wanted.has(i.id) && (i.position.x !== wanted.get(i.id).position.x || i.position.y !== wanted.get(i.id).position.y));
    if (moved.length) await OBR.scene.local.updateItems(moved, drafts => {
      for (const i of drafts) i.position = wanted.get(i.id).position;
    });
    soundBadges.clear();
    for (const [key,label] of wanted) soundBadges.set(key,label.metadata[badgeKey]);
  });
  badgeQueue = update.catch(console.warn);
  return badgeQueue;
}
export function setupAudioPanel() {
  OBR.broadcast.onMessage(channel + "/ready", async ({ connectionId }) => {
    if (connectionId !== await OBR.player.getConnectionId()) return;
    panelActive = true;
    opening = false;
    await publishAudio();
  });
  OBR.broadcast.onMessage(channel + "/badge", async ({data, connectionId}) => {
    if (connectionId !== await OBR.player.getConnectionId()) return;
    if (data.hide) hidden.add(data.source); else hidden.delete(data.source);
    await syncBadges();
    await publishAudio();
  });
  OBR.broadcast.onMessage(channel + "/closed", async ({ connectionId }) => {
    if (connectionId !== await OBR.player.getConnectionId()) return;
    panelActive = opening = false;
  });
}
function publishAudio() {
  return OBR.broadcast.sendMessage(channel, { sounds:currentAudio, hidden:[...hidden], focused }, { destination:"LOCAL" });
}
export async function openAudioPanel(source = null) {
  focused = source;
  if (panelActive && await OBR.popover.getWidth(channel)) {
    await OBR.popover.setHeight(channel, 225);
    await OBR.broadcast.sendMessage(channel + "/expand", {}, { destination:"LOCAL" });
    return publishAudio();
  }
  if (opening) return;
  opening = true;
  try {
    await OBR.popover.open({ id: channel, url: new URL("./audio.html", location.href).href,
      width: 285, height: 225, anchorReference: "POSITION",
      anchorPosition: { left: 16, top: (await OBR.viewport.getHeight()) - 16 },
      transformOrigin: { horizontal: "LEFT", vertical: "BOTTOM" },
      disableClickAway: true });
  } finally { opening = false; }
}

// A one-shot keeps its original audience. A loop follows its source and
// recomputes distance to the listener whenever either token moves.
export function audibleSounds(sounds, items, assignment, playerId, gm, dpi) {
  const byId = new Map(items.map(item => [item.id, item.position]));
  const listener = byId.get(assignment?.tokenId);
  const audible = {};
  for (const [id, sound] of Object.entries(sounds || {})) {
    if (!sound.continuous) {
      if (gm || sound.heard?.includes(playerId)) audible[id] = sound;
      continue;
    }
    const position = byId.get(sound.sourceId) || (sound.hidden ? sound.position : null);
    if (!position || (!gm && (!listener || Math.hypot(listener.x-position.x, listener.y-position.y) > dpi*sound.radius))) continue;
    audible[id] = { ...sound, position };
  }
  return audible;
}

const duration = 3000;
const circle = Array.from({ length: 48 }, (_, index) => {
  const angle = index * Math.PI / 24;
  return { x: Math.cos(angle), y: Math.sin(angle) };
});
let generation = 0;
let timer;
let known = null;
let waveQueue = Promise.resolve();
export function resetSounds() {
  generation++;
  clearTimeout(timer);
  known = null;
  currentAudio = {};
  if (panelActive) void publishAudio().catch(console.warn);
  hidden.clear();
  soundBadges.clear();
}

export async function syncSounds(sounds, playerId, gm, dpi) {
  const revision = ++generation;
  clearTimeout(timer);
  const recent = Object.entries(sounds || {}).filter(([, s]) =>
    s.continuous || Date.now() < s.time + duration);
  badgeDpi = dpi;
  currentAudio = gm ? {} : Object.fromEntries(recent.map(([id,s]) => [id, {
    source:s.sourceId || id, clip:s.clip, continuous:s.continuous, time:s.time, position:s.position
  }]));
  await syncBadges();
  if (panelActive) void publishAudio().catch(console.warn);
  if (!gm && known && recent.some(([id]) => !known.has(id))) {
    OBR.notification.show("Вы слышите звук.", "INFO");
  }
  known = new Set(recent.map(([id]) => id));
  const waves = recent.flatMap(([id, sound]) => [0, 1, 2].map(index => ({
    id: stableId(MARK + "/wave/" + id + "/" + index), sound, index, eventId: id
  })));
  async function frame(first) {
    if (revision !== generation) return;
    const now = Date.now();
    const active = waves.filter(w => w.sound.continuous || now < w.sound.time + duration);
    const ids = new Set(active.map(w => w.id));
    if (first) {
      const current = await OBR.scene.local.getItems(i => i.metadata?.[MARK]);
      const remove = current.filter(i => !ids.has(i.id)).map(i => i.id);
      if (remove.length) await OBR.scene.local.deleteItems(remove);
      const present = new Set(current.map(i => i.id));
      const add = active.filter(w => !present.has(w.id)).map(w =>
        buildCurve().id(w.id).name("Звуковая волна").position(w.sound.position)
          .points(circle).closed(true).tension(0).fillOpacity(0).strokeColor("#8ee7ff").strokeOpacity(0)
          .strokeWidth(2).layer("POPOVER").locked(true).disableHit(true).metadata({ [MARK]: w.eventId }).build());
      if (add.length) await OBR.scene.local.addItems(add);
    }
    const expired = waves.filter(w => !ids.has(w.id));
    if (expired.length) {
      if (!first) await OBR.scene.local.deleteItems(expired.map(w => w.id));
      for (const w of expired) { waves.splice(waves.indexOf(w), 1); delete currentAudio[w.eventId]; }
      await syncBadges();
      if (panelActive) void publishAudio().catch(console.warn);
    }
    if (!active.length || revision !== generation) return;
    const byId = new Map(active.map(w => [w.id, w]));
    await OBR.scene.local.updateItems([...ids], drafts => {
      for (const draft of drafts) {
        const { sound, index } = byId.get(draft.id);
        draft.position = sound.position;
        const elapsed = Math.max(0, now - sound.time);
        const t = ((sound.continuous ? elapsed % 4000 : elapsed) - index * 350) / (duration - 700);
        const radius = dpi * (0.18 + Math.min(sound.radius, 2.5) * Math.max(0, Math.min(1,t)));
        draft.points = circle.map(p => ({ x: p.x * radius, y: p.y * radius }));
        draft.style.strokeOpacity = t < 0 || t >= 1 ? 0 : 0.9 * (1-t);
      }
    });
    if (revision === generation) timer = setTimeout(() => schedule(false), 80);
  }
  function schedule(first) {
    const next = waveQueue.then(() => frame(first));
    waveQueue = next.catch(error => {
      console.warn("Звуковые волны", error);
      if (revision === generation) timer = setTimeout(() => schedule(true), 500);
    });
    return waveQueue;
  }
  return schedule(true);
}

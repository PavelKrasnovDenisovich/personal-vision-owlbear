import OBR, { buildCurve } from "@owlbear-rodeo/sdk";
import { stableId } from "./native-vision.js";

export const SOUNDS = "ru.codex.personal-vision/sounds";
const MARK = "ru.codex.personal-vision/sound-marker";

export async function emitSound(state, { sourceId, point, radiusCells }) {
  const [items, dpi, metadata] = await Promise.all([
    OBR.scene.items.getItems(), OBR.scene.grid.getDpi(), OBR.scene.getMetadata(),
  ]);
  const source = items.find(item => item.id === sourceId);
  const position = sourceId ? source?.position : point;
  if (!Number.isFinite(position?.x) || !Number.isFinite(position?.y)) {
    return OBR.notification.show("Источник звука не найден.", "WARNING");
  }
  const radius = Math.max(1, Math.min(200, Number(radiusCells) || 8));
  const heard = Object.values(state.assignments || {}).filter(entry => {
    const listener = items.find(item => item.id === entry.tokenId)?.position;
    return listener && Math.hypot(listener.x - position.x, listener.y - position.y) <= radius * dpi;
  }).map(entry => entry.playerId);
  const sound = { position: { ...position }, radius, heard, time: Date.now(), name: source?.name || "Точка на карте" };
  await OBR.scene.setMetadata({ [SOUNDS]: { ...metadata[SOUNDS], [crypto.randomUUID()]: sound } });
  OBR.notification.show(heard.length ? "Звук отмечен. Персонажей в радиусе — " + heard.length : "Звук отмечен. В радиусе нет привязанных персонажей.");
}

async function playTone() {
  try {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (Context) {
      const audio = new Context();
      // Autoplay may leave resume pending forever.
      window.setTimeout(() => audio.close().catch(() => {}), 1600);
      await audio.resume();
      if (audio.state === "running") {
        const oscillator = audio.createOscillator();
        const gain = audio.createGain();
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(520, audio.currentTime);
        oscillator.frequency.linearRampToValueAtTime(680, audio.currentTime + 0.11);
        gain.gain.setValueAtTime(0.0001, audio.currentTime);
        gain.gain.linearRampToValueAtTime(0.055, audio.currentTime + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.22);
        oscillator.connect(gain);
        gain.connect(audio.destination);
        oscillator.start();
        oscillator.stop(audio.currentTime + 0.23);

      } else {
        await audio.close();
      }
    }
  } catch (error) {
    console.debug("Звуковой сигнал браузера недоступен", error);
  }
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
}

export function syncSounds(sounds, playerId, gm, dpi) {
  const revision = ++generation;
  clearTimeout(timer);
  const recent = Object.entries(sounds || {}).filter(([, s]) =>
    Date.now() < s.time + duration && (gm || s.heard.includes(playerId)));
  if (!gm && known && recent.some(([id]) => !known.has(id))) {
    OBR.notification.show("Вы слышите звук.", "INFO");
    void playTone();
  }
  known = new Set(recent.map(([id]) => id));
  const waves = recent.flatMap(([id, sound]) => [0, 1, 2].map(index => ({
    id: stableId(MARK + "/wave/" + id + "/" + index), sound, index, eventId: id
  })));
  async function frame(first) {
    if (revision !== generation) return;
    const now = Date.now();
    const active = waves.filter(w => now < w.sound.time + duration);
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
      for (const w of expired) waves.splice(waves.indexOf(w), 1);
    }
    if (!active.length || revision !== generation) return;
    const byId = new Map(active.map(w => [w.id, w]));
    await OBR.scene.local.updateItems([...ids], drafts => {
      for (const draft of drafts) {
        const { sound, index } = byId.get(draft.id);
        const t = (now - sound.time - index * 350) / (duration - 700);
        const radius = dpi * (0.18 + Math.min(sound.radius, 2.5) * Math.max(0, Math.min(1,t)));
        draft.points = circle.map(p => ({ x: p.x * radius, y: p.y * radius }));
        draft.style.strokeOpacity = t < 0 || t >= 1 ? 0 : 0.9 * (1-t);
      }
    });
    if (revision === generation) timer = setTimeout(() => schedule(false), 80);
  }
  function schedule(first) {
    const next = waveQueue.then(() => frame(first));
    waveQueue = next.catch(error => console.warn("Звуковые волны", error));
    return next;
  }
  return schedule(true);
}

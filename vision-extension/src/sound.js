import OBR, { buildCurve, buildLabel } from "@owlbear-rodeo/sdk";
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

function marker(id, sound) {
  return buildLabel().id(stableId(MARK + id)).name("Откуда доносился звук")
    .position(sound.position).plainText("🔊").padding(4).fontSize(21)
    .backgroundColor("#103c49").backgroundOpacity(0.94).cornerRadius(12)
    .pointerWidth(9).pointerHeight(7).minViewScale(0.8).maxViewScale(1.2)
    .layer("POPOVER").locked(true).disableHit(true).metadata({ [MARK]: id }).build();
}

let known = null;
export function resetSounds() { known = null; }

export async function syncSounds(sounds, playerId, gm, dpi) {
  const entries = Object.entries(sounds || {}).filter(([, s]) => gm || s.heard.includes(playerId));
  const visible = new Set(entries.map(([id]) => id));
  const fresh = entries.filter(([id]) => known && !known.has(id));
  known = visible;
  if (!gm && fresh.length) {
    OBR.notification.show("🔊 Вы слышите звук. Место отмечено на карте.", "INFO");
    void playTone();
  }
  const existing = await OBR.scene.local.getItems(item => item.metadata?.[MARK]);
  const obsolete = existing.filter(item => !visible.has(item.metadata[MARK]));
  if (obsolete.length) await OBR.scene.local.deleteItems(obsolete.map(item => item.id));
  const present = new Set(existing.map(item => item.id));
  const add = entries.map(([id, s]) => marker(id, s)).filter(item => !present.has(item.id));
  if (add.length) await OBR.scene.local.addItems(add);
  // Only the wave fades. Its origin is never attached to a moving item.
  for (const [id, sound] of fresh) {
    const ring = buildCurve().name("Зона слышимости").position(sound.position)
      .points(Array.from({ length: 64 }, (_, i) => {
        const a = i * Math.PI / 32;
        return { x: Math.cos(a) * dpi * sound.radius, y: Math.sin(a) * dpi * sound.radius };
      }))
      .closed(true).fillOpacity(0).strokeColor("#4cc9f0").strokeOpacity(0.65).strokeWidth(3)
      .layer("POPOVER").locked(true).disableHit(true).metadata({ [MARK]: id }).build();
    await OBR.scene.local.addItems([ring]);
    setTimeout(() => OBR.scene.local.deleteItems([ring.id]).catch(() => {}), 3500);
  }
}

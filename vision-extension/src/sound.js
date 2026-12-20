import OBR, { buildCurve, buildLabel } from "@owlbear-rodeo/sdk";

const EXTENSION_ID = "ru.codex.personal-vision";
const SOUND_MARKER_KEY = `${EXTENSION_ID}/sound-marker`;

export async function clearLocalSoundMarkers() {
  const localItems = await OBR.scene.local.getItems().catch(() => []);
  const ids = localItems.filter((item) => item.metadata?.[SOUND_MARKER_KEY]).map((item) => item.id);
  if (ids.length) await OBR.scene.local.deleteItems(ids).catch(() => {});
}

export async function showSoundMarker(position, radius, durationMs = 6500, showNotice = true) {
  const radiusPoints = Array.from({ length: 40 }, (_, index) => {
    const angle = (Math.PI * 2 * index) / 40;
    return { x: position.x + Math.cos(angle) * radius, y: position.y + Math.sin(angle) * radius };
  });
  const ring = buildCurve()
    .id(crypto.randomUUID())
    .name("Зона слышимости")
    .points(radiusPoints)
    .closed(true)
    .fillOpacity(0)
    .strokeColor("#4cc9f0")
    .strokeOpacity(0.62)
    .strokeWidth(3)
    .layer("POPOVER")
    .locked(true)
    .disableHit(true)
    .metadata({ [SOUND_MARKER_KEY]: true })
    .build();
  const icon = buildLabel()
    .id(crypto.randomUUID())
    .name("Слышен звук")
    .plainText("🔊")
    .position(position)
    .width(42)
    .height(42)
    .fontSize(34)
    .textAlign("CENTER")
    .textAlignVertical("MIDDLE")
    .fillColor("#f8fbff")
    .fillOpacity(1)
    .strokeColor("#10202a")
    .strokeOpacity(0.95)
    .strokeWidth(2)
    .layer("POPOVER")
    .locked(true)
    .disableHit(true)
    .metadata({ [SOUND_MARKER_KEY]: true })
    .build();
  await OBR.scene.local.addItems([ring, icon]);
  if (showNotice) await OBR.notification.show("🔊 Слышен звук поблизости.", "INFO");
  try {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (Context) {
      const audio = new Context();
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
        window.setTimeout(() => audio.close().catch(() => {}), 400);
      } else {
        await audio.close();
      }
    }
  } catch (error) {
    console.debug("Звуковой сигнал браузера недоступен", error);
  }
  window.setTimeout(() => OBR.scene.local.deleteItems([ring.id, icon.id]).catch(() => {}), durationMs);
}

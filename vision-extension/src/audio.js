import OBR from "@owlbear-rodeo/sdk";

const channel = "ru.codex.personal-vision/audio-player";
const button = document.querySelector("#enable");
const status = document.querySelector("#status");
const tracks = new Map();
const consumed = new Set();
let context, output, desired = {}, enabled = false;

function stop(id) {
  const track = tracks.get(id);
  tracks.delete(id);
  if (track.node) { track.node.stop(); track.node.disconnect(); }
}

function reconcile() {
  for (const [id, track] of tracks) {
    if (!enabled || !desired[id] || track.time !== desired[id].time) stop(id);
  }
  for (const id of consumed) if (!desired[id]) consumed.delete(id);
  if (!enabled) return;
  for (const [id, sound] of Object.entries(desired)) {
    if (tracks.has(id) || (!sound.continuous && (consumed.has(id) || Date.now()-sound.time >= 3000))) continue;
    const url = sound.clip && sound.clip !== "steps" ? sound.clip : "./footsteps.wav";
    // The player gesture resumes the context. Decode samples into it so new
    // loops can begin later without another gesture in the background iframe.
    startSample(id, sound, url);
  }
}
function startSample(id, sound, url) {
  const track = { time:sound.time, node:null };
  tracks.set(id, track);
  (async () => {
    const response = await fetch(url);
    if (!response.ok) throw Error("Запись недоступна");
    const buffer = await context.decodeAudioData(await response.arrayBuffer());
    if (tracks.get(id) !== track) return;
    if (!sound.continuous && Date.now()-sound.time >= 3000) { tracks.delete(id); return; }
    const node = context.createBufferSource();
    track.node = node;
    node.buffer = buffer;
    node.loop = Boolean(sound.continuous);
    node.connect(output);
    if (!sound.continuous) consumed.add(id);
    node.onended = () => { if (tracks.get(id) === track) tracks.delete(id); node.disconnect(); };
    node.start();
  })().catch(() => {
    if (tracks.get(id) !== track) return;
    tracks.delete(id);
    status.textContent = "Не удалось загрузить запись. Для своей ссылки проверьте доступ и CORS.";
  });
}

button.onclick = async () => {
  try {
    if (!context) { context = new AudioContext(); output = context.createGain(); output.gain.value = 0.55; output.connect(context.destination); }
    if (!enabled) await context.resume();
    enabled = !enabled;
    button.textContent = enabled ? "Выключить звук" : "Включить звук";
    status.textContent = enabled ? "Звук включён для этой комнаты." : "Звук выключен.";
    reconcile();
  } catch { status.textContent = "Браузер заблокировал звук."; }
};
OBR.onReady(async () => {
  const own = await OBR.player.getConnectionId();
  OBR.broadcast.onMessage(channel, ({ data, connectionId }) => {
    if (connectionId === own) { desired = data || {}; reconcile(); }
  });
  await OBR.broadcast.sendMessage(channel + "/ready", {}, { destination:"LOCAL" });
  window.addEventListener("pagehide", () => {
    void OBR.broadcast.sendMessage(channel + "/closed", {}, { destination:"LOCAL" });
    if (context) void context.close();
  }, { once:true });
});

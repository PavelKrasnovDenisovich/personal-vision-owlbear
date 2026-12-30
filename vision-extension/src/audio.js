import { clips, clipUrl } from "./clips.js";
import OBR from "@owlbear-rodeo/sdk";

const channel = "ru.codex.personal-vision/audio-player";
const list = document.querySelector("#list");
const fold = document.querySelector("#fold");
let hidden = new Set(), focused = null, folded = false, preferencesKey;
let enabled = new Set();
const status = document.querySelector("#status");
const tracks = new Map();
const consumed = new Set();
let context, output, desired = {};

function stop(id) {
  const track = tracks.get(id);
  tracks.delete(id);
  if (track.node) { track.node.stop(); track.node.disconnect(); }
}

function reconcile() {
  for (const [id, track] of tracks) {
    if (!desired[id] || !enabled.has(desired[id].source) || track.time !== desired[id].time) stop(id);
  }
  for (const id of consumed) if (!desired[id]) consumed.delete(id);
  if (!context || context.state !== "running") return;
  for (const [id, sound] of Object.entries(desired)) {
    if (!enabled.has(sound.source) || tracks.has(id) || (!sound.continuous && (consumed.has(id) || Date.now()-sound.time >= 3000))) continue;
    const url = clipUrl(sound.clip);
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

function render() {
  list.replaceChildren();
  list.hidden = status.hidden = folded;
  fold.textContent = folded ? "Развернуть" : "Свернуть";
  const sources = new Map(Object.values(desired).map(s => [s.source,s]));
  if (!sources.size) list.textContent = "Сейчас поблизости нет слышимых источников.";
  for (const [source,s] of [...sources].sort(([a],[b]) => Number(b === focused)-Number(a === focused))) {
    const row = document.createElement("section");
    row.className = "row";
    const title = document.createElement("strong");
    title.textContent = (s.name || "Источник") + " · " + (clips[s.clip || "steps"]?.[0] || "Запись");
    const toggle = document.createElement("button");
    const active = enabled.has(source) && context?.state === "running";
    toggle.textContent = active ? "Заглушить" : "Включить звук";
    toggle.setAttribute("aria-pressed", String(active));
    toggle.onclick = async () => {
      try {
        if (active) enabled.delete(source);
        else {
          if (!context) { context = new AudioContext(); output = context.createGain(); output.gain.value = 0.55; output.connect(context.destination); }
          await context.resume();
          enabled.add(source);
        }
        try { sessionStorage.setItem(preferencesKey, JSON.stringify([...enabled])); } catch {}
        status.textContent = "";
        reconcile();
        render();
      } catch { status.textContent = "Браузер заблокировал звук."; }
    };
    const badge = document.createElement("button");
    badge.textContent = hidden.has(source) ? "Вернуть значок" : "Скрыть значок";
    badge.onclick = () => OBR.broadcast.sendMessage(channel + "/badge", {source,hide:!hidden.has(source)}, {destination:"LOCAL"});
    row.append(title,toggle,badge);
    list.append(row);
  }
}
async function resize(compact) {
  folded = compact;
  render();
  await OBR.popover.setHeight(channel, compact ? 44 : 225);
}
fold.onclick = () => resize(!folded);
OBR.onReady(async () => {
  const own = await OBR.player.getConnectionId();
  preferencesKey = channel + "/" + await OBR.player.getId();
  try { enabled = new Set(JSON.parse(sessionStorage.getItem(preferencesKey) || "[]")); } catch {}
  OBR.broadcast.onMessage(channel, ({ data, connectionId }) => {
    if (connectionId !== own || !data) return;
    desired = data.sounds || {};
    hidden = new Set(data.hidden || []);
    focused = data.focused;
    reconcile();
    render();
  });
  OBR.broadcast.onMessage(channel + "/expand", ({connectionId}) => {
    if (connectionId === own) void resize(false);
  });
  await OBR.broadcast.sendMessage(channel + "/ready", {}, { destination:"LOCAL" });
  window.addEventListener("pagehide", () => {
    void OBR.broadcast.sendMessage(channel + "/closed", {}, { destination:"LOCAL" });
    if (context) void context.close();
  }, { once:true });
});

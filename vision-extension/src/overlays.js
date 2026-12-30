import OBR, { buildCurve, buildImage, buildLabel } from "@owlbear-rodeo/sdk";
import { wallLayout, footprint, isPortal, midpoint, obstructed, pointsOf } from "./geometry.js";
import { ambientPhase, stableId, visionLights } from "./native-vision.js";

const CONTROL = "ru.codex.personal-vision/portal";
const QUICK = "ru.codex.personal-vision/quick";
export const controls = new Map();

export function wallStyle(wall) {
  const door = wall.kind === "door";
  if (!isPortal(wall)) return { name: "Стена обзора", color: "#d58acd", dash: [] };
  return {
    name: door ? (wall.open ? "Дверь открыта" : "Дверь закрыта") : (wall.open ? "Окно открыто" : "Окно закрыто"),
    color: wall.open ? "#68d391" : door ? "#e6a650" : "#62cdf3",
    dash: wall.open ? [8, 6] : [],
  };
}

function canSee(position, listener, lights, segments) {
  if (!listener || obstructed(listener.position, position, segments)) return false;
  return lights.some(light =>
    Math.hypot(light.position.x - position.x, light.position.y - position.y) <= light.attenuationRadius &&
    !obstructed(light.position, position, segments));
}

export async function syncControls(state, items, dpi, playerId, gm, assignment) {
  const walls = state.walls || {};
  const segments = wallLayout(walls, dpi).segments;
  const active = assignment || Object.values(state.assignments || {}).find(a => a.playerId === playerId);
  const lights = gm ? [] : visionLights(state, active, items, dpi, segments);
  const listener = items.find(item => item.id === active?.tokenId);
  const wanted = new Map();
  for (const [id, wall] of Object.entries(walls)) {
    if (!isPortal(wall)) continue;
    const position = midpoint(pointsOf(wall));
    const nearby = active?.mode !== "blind" && listener && Math.hypot(listener.position.x - position.x, listener.position.y - position.y) <= dpi * 1.5;
    if (!gm && !nearby && !canSee(position, listener, lights, segments)) continue;
    const key = stableId(CONTROL + id);
    const file = wall.kind + (wall.open ? "-open.png" : "-closed.png");
    const label = buildImage({ url: new URL("./" + file, location.href).href,
      width: 64, height: 64, mime: "image/png" }, { dpi: 128, offset: { x: 32, y: 32 } })
      .id(key).name(wallStyle(wall).name).position(position)
      .layer("POPOVER").locked(false).disableHit(false)
      .metadata({ [CONTROL]: id }).build();
    wanted.set(key, label);
  }
  const old = await OBR.scene.local.getItems(i => i.metadata?.[CONTROL]);
  const remove = old.filter(i => i.type !== "IMAGE" || !wanted.has(i.id)).map(i => i.id);
  if (remove.length) await OBR.scene.local.deleteItems(remove);
  controls.clear();
  for (const [key, label] of wanted) {
    const id = label.metadata[CONTROL];
    controls.set(key, { id, open: !walls[id].open, position: label.position });
  }
  const update = old.filter(i => {
    const next = wanted.get(i.id);
    return i.type === "IMAGE" && next && (next.name !== i.name || next.position.x !== i.position.x || next.position.y !== i.position.y);
  });
  if (update.length) await OBR.scene.local.updateItems(update, drafts => {
    for (const draft of drafts) {
      const { name, position, image } = wanted.get(draft.id);
      Object.assign(draft, { name, position, image });
    }
  });
  const add = [...wanted.values()].filter(i => !old.some(o => o.type === "IMAGE" && o.id === i.id));
  if (add.length) await OBR.scene.local.addItems(add);
}

let timer;
let quick;
let quickVisible = true;
export function beginQuick(request, redraw) {
  clearTimeout(timer);
  quick = request;
  if (request) timer = setTimeout(() => { quick = null; redraw(); }, 5000);
  redraw();
}

export function quickAmbient() { return quick?.ambient; }

export async function syncQuick(state, items, dpi) {
  if (!quick && !quickVisible) return;
  const old = await OBR.scene.local.getItems(i => i.metadata?.[QUICK]);
  const request = quick;
  const desired = [];
  if (request) {
    const { tokenId, assignment, ambient } = request;
    const token = items.find(i => i.id === tokenId);
    const active = assignment || state.assignments?.[tokenId];
    if (token && active) {
      const segments = wallLayout(state.walls || {}, dpi).segments;
      const lights = visionLights({ ...state, ambient: ambientPhase(ambient || state.ambient, state.ambientStart, state.frameTime).ambient }, active, items, dpi, segments);
      for (const light of lights) {
        if (light.lightType !== "PRIMARY") continue;
        const color = light.metadata.sourceKey.startsWith("vision/") ? "#6de7e0" : "#ffd37a";
        desired.push(buildCurve().id(stableId(QUICK + light.id)).name("Быстрый обзор")
          .points(footprint(light.position, light.attenuationRadius, segments))
          .closed(true).tension(0).fillColor(color).fillOpacity(0.18)
          .strokeColor(color).strokeOpacity(0.9).strokeWidth(2)
          .layer("CONTROL").locked(true).disableHit(true).metadata({ [QUICK]: true }).build());
      }
      if (!desired.length) {
        desired.push(buildLabel().name("Обзор").plainText(active.mode === "blind" ? "Ослеплён" : "Нет света")
          .position(token.position).backgroundColor("#243340").layer("CONTROL")
          .locked(true).disableHit(true).metadata({ [QUICK]: true }).build());
      }
    }
  }
  const remove = old.filter(i => !desired.some(d => d.id === i.id));
  if (remove.length) await OBR.scene.local.deleteItems(remove.map(i => i.id));
  quickVisible = desired.length > 0;
  const add = desired.filter(i => !old.some(o => o.id === i.id));
  if (add.length) await OBR.scene.local.addItems(add);
  const update = old.filter(i => desired.some(d => d.id === i.id));
  if (update.length) await OBR.scene.local.updateItems(update, drafts => {
    for (const draft of drafts) draft.points = desired.find(d => d.id === draft.id).points;
  });
}

import { edges, obstructed, sightWalls } from "./geometry.js";
import OBR, { buildEffect, buildLight, buildWall } from "@owlbear-rodeo/sdk";

const EXTENSION_ID = "ru.codex.personal-vision";
const STATE_KEY = `${EXTENSION_ID}/state`;
const NATIVE_KEY = `${EXTENSION_ID}/native-item`;
let updateQueue = Promise.resolve();

export function stableId(value) {
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (const char of value) {
    a = Math.imul(a ^ char.charCodeAt(0), 0x01000193);
    b = Math.imul(b ^ char.charCodeAt(0), 0x85ebca6b);
  }
  const c = Math.imul(a ^ 0x27d4eb2d, 0x165667b1);
  const d = Math.imul(b ^ 0x85ebca77, 0xc2b2ae3d);
  const hex = [a, b, c, d].map((part) => (part >>> 0).toString(16).padStart(8, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function itemById(items, id) { return items.find((item) => item.id === id); }

function namedLight(item) {
  const name = String(item.name || "").trim().toLocaleLowerCase("ru-RU");
  const profiles = {
    candle: { brightCells: 1, dimCells: 2, presetName: "Свеча" }, свеча: { brightCells: 1, dimCells: 2, presetName: "Свеча" },
    torch: { brightCells: 4, dimCells: 8, presetName: "Факел" }, факел: { brightCells: 4, dimCells: 8, presetName: "Факел" },
    lantern: { brightCells: 6, dimCells: 12, presetName: "Фонарь" }, фонарь: { brightCells: 6, dimCells: 12, presetName: "Фонарь" },
  };
  return profiles[name] || null;
}

function makeLight(id, name, item, radius, lightType, zIndex = 1, attached = true) {
  const stableItemId = stableId(`${EXTENSION_ID}/light/${id}`);
  const builder = buildLight()
    .id(stableItemId)
    .name(name)
    .position(item.position);
  if (attached) builder.attachedTo(item.id);
  return builder
    .layer("FOG")
    .locked(true)
    .disableHit(true)
    .disableAutoZIndex(true)
    .zIndex(zIndex)
    .metadata({ [NATIVE_KEY]: true, sourceKey: id })
    .attenuationRadius(Math.max(0, radius))
    .sourceRadius(0)
    .falloff(1)
    .innerAngle(360)
    .outerAngle(360)
    .lightType(lightType)
    .build();
}

function makeWall(id, wall, level, blockMovement) {
  return buildWall()
    .id(stableId(`${EXTENSION_ID}/wall/${id}`))
    .name(wall.name || "Личный обзор · стена")
    .layer("FOG")
    .locked(true)
    .disableHit(true)
    .disableAutoZIndex(true)
    .zIndex(level)
    .metadata({ [NATIVE_KEY]: true, wallId: id })
    .points(wall.points || [wall.start, wall.end])
    .doubleSided(true)
    .blocking(blockMovement)
    .build();
}

const equalShape = (a, b) => [
  "sksl", "uniforms", "type", "position", "attachedTo", "attenuationRadius", "sourceRadius", "falloff",
  "innerAngle", "outerAngle", "lightType", "points", "doubleSided", "blocking", "zIndex",
].every((key) => JSON.stringify(a?.[key]) === JSON.stringify(b?.[key]));

export function visionLights(state, active, sceneItems, cellSize, segments) {
  const desired = [];
  if (active && active.mode !== "blind") {
    const token = itemById(sceneItems, active.tokenId);
    if (!token) return desired;
    const visionCells = state.ambient === "dark"
      ? Number(active.darkvisionCells) || 0
      : Number(active.brightCells ?? 12);
    if (visionCells > 0) {
      desired.push(makeLight(`vision/${active.tokenId}`, "Личный обзор · токен", token, visionCells * cellSize, "PRIMARY"));
    }

    const lights = new Map(Object.entries(state.lights || {}));
    for (const item of sceneItems) {
      const profile = namedLight(item);
      if (profile && item.type === 'IMAGE' && !lights.has(item.id)) lights.set(item.id, profile);
    }
    for (const [sourceId, profile] of lights) {
      const source = itemById(sceneItems, sourceId);
      if (!source || source.visible === false || obstructed(token.position, source.position, segments)) continue;
      if (state.ambient !== "dark" && !(visionCells > 0)) continue;
      const radius = Math.max(Number(profile.dimCells) || 0, Number(profile.brightCells) || 0);
      if (radius <= 0) continue;
      desired.push(makeLight(
        `source/${sourceId}`,
        profile.name || source.name || profile.presetName || "Источник света",
        source,
        radius * cellSize,
        state.ambient === "dark" ? "PRIMARY" : "SECONDARY",
      ));
    }
  }

  return desired;
}

// Darkvision darkens only the local view. Each lamp lifts the shade inside
// its visible radius. Fog still determines which map pixels are visible.
function nightShade(lights, state, items, dpi, segments) {
  const uniforms = [];
  const checks = [];
  const declarations = [];
  for (const light of lights) {
    if (!light.metadata.sourceKey.startsWith("source/")) continue;
    const source = items.find(item => item.id === light.attachedTo);
    const profile = state.lights?.[source.id] || namedLight(source);
    const outer = light.attenuationRadius;
    const inner = Math.min(outer, (Number(profile?.brightCells) || outer / dpi / 2) * dpi);
    const name = "lamp" + checks.length;
    uniforms.push({ name, value: light.position });
    declarations.push("uniform float2 " + name + ";");
    const near = segments.filter(([a,b]) =>
      Math.min(a.x,b.x) <= light.position.x + outer && Math.max(a.x,b.x) >= light.position.x - outer &&
      Math.min(a.y,b.y) <= light.position.y + outer && Math.max(a.y,b.y) >= light.position.y - outer);
    const vector = p => "float2(" + p.x.toFixed(2) + "," + p.y.toFixed(2) + ")";
    const blocks = near.map(([a,b]) => "blocked(" + name + ",p," + vector(a) + "," + vector(b) + ")");
    checks.push("d=distance(p," + name + "); if(d<" + outer.toFixed(2) +
      (blocks.length ? " && !(" + blocks.join(" || ") + ")" : "") +
      ") shade=min(shade, 0.55*smoothstep(" + inner.toFixed(2) + "," + (outer+0.01).toFixed(2) + ",d));");
  }
  const shader = declarations.join("\n") + `
    float det(float2 a,float2 b){return a.x*b.y-a.y*b.x;}
    bool blocked(float2 o,float2 p,float2 a,float2 b){
      float2 ray=p-o, edge=b-a;
      float den=det(ray,edge);
      if(abs(den)<0.0001)return false;
      float t=det(a-o,edge)/den, u=det(a-o,ray)/den;
      return t>0.0001 && t<0.9999 && u>=0.0 && u<=1.0;
    }
    half4 main(float2 p){float shade=0.55; float d;
      ${checks.join("\n")}
      return half4(0.0,0.0,0.0,shade);
    }`;
  return buildEffect().id(stableId("personal-vision/night-shade")).name("Тусклое тёмное зрение")
    .effectType("VIEWPORT").layer("POST_PROCESS").disableAutoZIndex(true).zIndex(3)
    .sksl(shader).uniforms(uniforms).locked(true).disableHit(true)
    .metadata({ [NATIVE_KEY]: true }).build();
}

async function applyDesiredItems(state, playerId, sceneItems, previewAssignment, suppressGmReveal) {
  const [dpi, existingItems, role] = await Promise.all([
    OBR.scene.grid.getDpi(),
    OBR.scene.local.getItems(),
    OBR.player.getRole(),
  ]);
  const cellSize = Number(dpi) > 0 ? Number(dpi) : 70;
  const active = previewAssignment || Object.values(state.assignments || {}).find((entry) => entry.playerId === playerId);
  const desired = [];

  if (!suppressGmReveal && role === "GM" && state.gmReveal?.[playerId]) {
    const center = await OBR.viewport.getPosition();
    desired.push(makeLight("gm-reveal", "Личный обзор · карта мастера", { position: center }, 10_000_000, "PRIMARY", 2, false));
  }

  const walls = state.walls || {};
  const paths = sightWalls(walls, cellSize);
  const segments = edges(paths);
  const lights = visionLights(state, active, sceneItems, cellSize, segments);
  desired.push(...lights);
  if (active && active.mode !== "blind" && state.ambient === "dark" &&
      !(role === "GM" && !suppressGmReveal && state.gmReveal?.[playerId])) {
    desired.push(nightShade(lights, state, sceneItems, cellSize, segments));
  }
  for (const path of paths) desired.push(makeWall(path.id, path, 1, role !== "GM"));

  // Level 0 is reserved for collision. Level 1 lights see through an open window.
  if (role !== "GM" && Object.keys(walls).length) {
    for (const [id, wall] of Object.entries(walls)) {
      if (wall.kind === "window" && wall.open) desired.push(makeWall("pane/" + id, wall, 0, true));
    }
    for (const token of sceneItems) {
      if (token.type !== "IMAGE" || token.layer !== "CHARACTER") continue;
      desired.push(makeLight("collision/" + token.id, "Граница движения", token, 0, "AUXILIARY", 0));
    }
  }

  const owned = existingItems.filter((item) => item.metadata?.[NATIVE_KEY]);
  const desiredById = new Map(desired.map((item) => [item.id, item]));
  const ownedById = new Map(owned.map((item) => [item.id, item]));
  const removeIds = owned.filter((item) => !desiredById.has(item.id)).map((item) => item.id);
  if (removeIds.length) await OBR.scene.local.deleteItems(removeIds);

  const addItems = [];
  const update = [];
  for (const [id, next] of desiredById) {
    const current = ownedById.get(id);
    if (!current) addItems.push(next);
    else if (!equalShape(current, next)) update.push(current);
  }
  if (update.length) await OBR.scene.local.updateItems(update, drafts => {
    for (const item of drafts) {
      const next = desiredById.get(item.id);
      if (item.type === "WALL") { item.points = next.points; item.blocking = next.blocking; }
      else {
        if (item.type === "EFFECT") { item.sksl = next.sksl; item.uniforms = next.uniforms; continue; }
        item.position = next.position;
        item.attenuationRadius = next.attenuationRadius;
        item.lightType = next.lightType;
      }
    }
  });
  if (addItems.length) await OBR.scene.local.addItems(addItems);
}

export function syncNativeVision(metadata, playerId, sceneItems, previewAssignment = null, suppressGmReveal = false) {
  const next = updateQueue.then(async () => {
    const state = metadata?.[STATE_KEY] || metadata || {};
    state.assignments ||= {};
    state.lights ||= {};
    state.walls ||= {};
    await applyDesiredItems(state, playerId, sceneItems, previewAssignment, suppressGmReveal);
  });
  updateQueue = next.catch((error) => console.warn("Не удалось обновить нативное зрение Owlbear", error));
  return next;
}

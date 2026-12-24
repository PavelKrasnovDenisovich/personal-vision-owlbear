import { edges, obstructed, sightWalls } from "./geometry.js";
import OBR, { buildLight, buildWall } from "@owlbear-rodeo/sdk";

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

function makeWall(id, wall, level = 1) {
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
    .blocking(true)
    .build();
}

const equalShape = (a, b) => [
  "type", "position", "attachedTo", "attenuationRadius", "sourceRadius", "falloff",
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
  desired.push(...visionLights(state, active, sceneItems, cellSize, edges(paths)));
  for (const path of paths) desired.push(makeWall(path.id, path));

  // Level 0 is reserved for collision. Level 1 lights see through an open window.
  if (Object.keys(walls).length) {
    for (const [id, wall] of Object.entries(walls)) {
      if (wall.kind === "window" && wall.open) desired.push(makeWall("pane/" + id, wall, 0));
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
      if (item.type === "WALL") item.points = next.points;
      else {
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

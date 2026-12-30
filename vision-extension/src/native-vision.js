import { obstructed, wallLayout } from "./geometry.js";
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

function makeLight(id, name, item, radius, lightType, zIndex = 1, attached = true, sourceRadius = 0) {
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
    .sourceRadius(sourceRadius)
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

export function lightPhase(profile, now) {
  const ms = Number(profile.blinkSeconds) * 1000;
  if (![1000, 5000, 10000].includes(ms)) return { lit: true, next: Infinity };
  const elapsed = Math.max(0, now - (profile.blinkStart || 0));
  return { lit: Math.floor(elapsed / ms) % 2 === 0, next: now + ms - elapsed % ms };
}

export function ambientPhase(mode, start, now) {
  if (!["blink1", "blink5", "blink10"].includes(mode)) return { ambient: mode || "bright", next: Infinity };
  const phase = lightPhase({ blinkSeconds: Number(mode.slice(5)), blinkStart: start }, now);
  return { ambient: phase.lit ? "bright" : "dark", next: phase.next };
}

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
      if (!lightPhase(profile, state.frameTime ?? Date.now()).lit) continue;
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

// A dense scene uses one conservative radial depth table per light origin.
const bins = 192;
const turn = Math.PI * 2;
const directions = Array.from({ length: bins }, (_, i) =>
  ({ x: Math.cos(i * turn / bins), y: Math.sin(i * turn / bins) }));

function radialDepth(origin, segments, reach) {
  const depths = Array(bins).fill(reach + 1);
  for (const [a,b] of segments) {
    const x = a.x - origin.x, y = a.y - origin.y;
    const dx = b.x - a.x, dy = b.y - a.y;
    const lengthSq = dx*dx + dy*dy;
    if (!lengthSq) continue;
    const nearest = Math.max(0, Math.min(1, -(x*dx + y*dy) / lengthSq));
    const minimum = Math.hypot(x + nearest*dx, y + nearest*dy);
    if (minimum > reach) continue;
    const cross = x*dy - y*dx;
    if (Math.abs(cross) < 1e-10) continue;
    let start = Math.atan2(y,x), end = Math.atan2(y+dy,x+dx);
    let first = Math.hypot(x,y), last = Math.hypot(x+dx,y+dy);
    if (cross < 0) { [start,end] = [end,start]; [first,last] = [last,first]; }
    if (end < start) end += turn;
    let closest = Math.atan2(y + nearest*dy, x + nearest*dx);
    if (closest < start - 1e-10) closest += turn;
    const from = Math.floor(start * bins / turn), to = Math.floor(end * bins / turn);
    let left = first;
    for (let i = from; i <= to; i++) {
      const index = (i + bins) % bins;
      const ray = directions[(index + 1) % bins];
      const right = i === to ? last : Math.abs(cross / (ray.x*dy - ray.y*dx));
      depths[index] = Math.min(depths[index], left, right);
      if (closest >= i*turn/bins && closest <= (i+1)*turn/bins)
        depths[index] = Math.min(depths[index], minimum);
      left = right;
    }
  }
  return depths;
}

function depthFunction(name, origin, segments, reach, uniforms) {
  const depths = radialDepth(origin, segments, reach);
  const declarations = [];
  for (let i = 0; i < bins; i += 3) {
    const key = name + "Depth" + (i/3);
    declarations.push("uniform float3 " + key + ";");
    uniforms.push({ name: key, value: { x: depths[i], y: depths[i+1], z: depths[i+2] } });
  }
  function lookup(lo, hi) {
    if (hi-lo === 3) {
      const key = name + "Depth" + (lo/3);
      return "return k<" + (lo+1) + "?" + key + ".x:k<" + (lo+2) + "?" + key + ".y:" + key + ".z;";
    }
    const mid = (lo+hi)/2;
    return "if(k<" + mid + "){" + lookup(lo,mid) + "}" + lookup(mid,hi);
  }
  return declarations.join("\n") + "\nfloat " + name + "Limit(float2 v){float k=floor(fract(atan(v.y,v.x)/6.28318530718+1.0)*" + bins + ".0);" + lookup(0,bins) + "}";
}

// A viewport effect receives map coordinates. Use the viewport transform only
// to sample the rendered scene, so moving the camera cannot move a wall.
export function playerMask(active, state, items, dpi, segments, lights) {
  const token = itemById(items, active.tokenId);
  const uniforms = [];
  const declarations = [];
  const samples = [];
  const literal = p => "float2(" + p.x.toFixed(3) + "," + p.y.toFixed(3) + ")";
  function origin(name, point) {
    uniforms.push({ name, value: point });
    declarations.push("uniform float2 " + name + ";");
  }
  if (token && active.mode !== "blind") {
    origin("eye", token.position);
    // Only walls within reach of a visible pixel can intersect a sight ray.
    const reach = lights.reduce((max, l) => Math.max(max,
      Math.hypot(l.position.x-token.position.x, l.position.y-token.position.y) + l.attenuationRadius), 0);
    const relevant = segments.filter(([a,b]) =>
      Math.min(a.x,b.x) <= token.position.x + reach && Math.max(a.x,b.x) >= token.position.x - reach &&
      Math.min(a.y,b.y) <= token.position.y + reach && Math.max(a.y,b.y) >= token.position.y - reach);
    const dense = relevant.length > 48;
    const blocked = (dense ? [] : relevant).map(([a,b]) => "if (crosses(o,p," + literal(a) + "," + literal(b) + ")) return false;");
    declarations.push("bool clearRay(float2 o,float2 p){" + blocked.join("\n") + "return true;}");
    if (dense) declarations.push(depthFunction("eye", token.position, relevant, reach, uniforms));
    function rayTest(name) {
      return dense ? "(distance(p," + name + ")<=" + name + "Limit(p-" + name + "))" : "clearRay(" + name + ",p)";
    }
    for (const light of lights) {
      const isEye = light.metadata.sourceKey.startsWith("vision/");
      const center = isEye ? "eye" : "lamp" + samples.length;
      const radius = light.attenuationRadius;
      if (!isEye) {
        origin(center, light.position);
        if (dense) declarations.push(depthFunction(center, light.position, relevant, radius, uniforms));
      }
      let brightness = state.ambient === "dark" ? "0.45" : "1.0";
      if (!isEye) {
        const profile = state.lights?.[light.attachedTo] || namedLight(itemById(items, light.attachedTo));
        const inner = Math.min(radius, Number(profile?.brightCells) * dpi || radius / 2);
        brightness = "mix(1.0,0.45,smoothstep(" + inner.toFixed(3) + "," + (radius + 0.01).toFixed(3) + ",d))";
      }
      const gate = isEye ? "" : " && " + rayTest(center);
      samples.push("{float d=distance(" + center + ",p); if(d<=" + radius.toFixed(3) + gate +
        "){ brightness=max(brightness," + brightness + ");" + (isEye && state.ambient === "dark" ? "" : " hasColor=true;") + "}}");
    }
    if (samples.length) { samples.unshift("if(" + rayTest("eye") + "){"); samples.push("}"); }
  }
  const shader = `uniform shader scene;
uniform float3x3 view;
float det2(float2 a,float2 b){return a.x*b.y-a.y*b.x;}
bool crosses(float2 o,float2 p,float2 a,float2 b){
  float2 r=p-o, e=b-a;
  float den=det2(r,e);
  if(abs(den)<0.00001)return false;
  float t=det2(a-o,e)/den,u=det2(a-o,r)/den;
  return t>0.000001 && t<0.999999 && u>=0.0 && u<=1.0;
}
${declarations.join("\n")}
half4 main(float2 p){
  float brightness=0.0;
  bool hasColor=false;
  ${samples.join("\n")}
  half4 color=scene.eval((float3(p,1.0)*view).xy);
  half gray=dot(color.rgb,half3(0.2126,0.7152,0.0722));
  return half4((hasColor ? color.rgb : half3(gray))*brightness,1.0);
}`;
  return buildEffect().id(stableId("personal-vision/player-mask")).name("Обзор персонажа")
    .effectType("VIEWPORT").layer("POST_PROCESS").disableAutoZIndex(true).zIndex(3)
    .sksl(shader).uniforms(uniforms).locked(true).disableHit(true)
    .metadata({ [NATIVE_KEY]: true }).build();
}

let appliedLayout;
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
  const layout = wallLayout(walls, cellSize);
  const { paths, segments } = layout;
  const lights = visionLights(state, active, sceneItems, cellSize, segments);
  desired.push(...lights);
  if (active && (role === "PLAYER" || suppressGmReveal)) {
    desired.push(playerMask(active, state, sceneItems, cellSize, segments, lights));
  }
  const updateWalls = appliedLayout !== layout;
  if (updateWalls) for (const path of paths) desired.push(makeWall(path.id, path, 1, role !== "GM"));

  // Level 0 is reserved for collision. Level 1 lights see through an open window.
  if (role !== "GM" && Object.keys(walls).length) {
    if (updateWalls) for (const [id, wall] of Object.entries(walls)) {
      if (wall.kind === "window" && wall.open) desired.push(makeWall("pane/" + id, wall, 0, true));
    }
    const token = itemById(sceneItems, active?.tokenId);
    if (token) {
      const radius = cellSize * 0.25;
      desired.push(makeLight("collision/" + token.id, "Граница движения", token, radius, "AUXILIARY", 0, true, radius));
    }
  }

  const owned = existingItems.filter((item) => item.metadata?.[NATIVE_KEY] && (updateWalls || item.type !== "WALL"));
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
        item.sourceRadius = next.sourceRadius;
        item.lightType = next.lightType;
      }
    }
  });
  if (addItems.length) await OBR.scene.local.addItems(addItems);
  appliedLayout = layout;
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

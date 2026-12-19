import OBR, { buildLight, buildWall } from "@owlbear-rodeo/sdk";

const EXTENSION_ID = "ru.codex.personal-vision";
const NATIVE_KEY = `${EXTENSION_ID}/native-item`;

function stableId(value) {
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

function lightItem({ id, name, position, attachedTo, radius, lightType }) {
  return buildLight()
    .id(stableId(`${EXTENSION_ID}/${id}`))
    .name(name)
    .position({ x: position.x, y: position.y })
    .attachedTo(attachedTo)
    .layer("FOG")
    .locked(true)
    .disableHit(true)
    .disableAutoZIndex(true)
    .zIndex(1)
    .metadata({ [NATIVE_KEY]: true, sourceId: id })
    .attenuationRadius(Math.max(0, radius))
    .sourceRadius(0)
    .falloff(1)
    .innerAngle(360)
    .outerAngle(360)
    .lightType(lightType)
    .build();
}

function wallItem(wallId, wall) {
  return buildWall()
    .id(stableId(`${EXTENSION_ID}/wall/${wallId}`))
    .name(wall.name || "Стена обзора")
    .layer("FOG")
    .locked(true)
    .disableHit(true)
    .disableAutoZIndex(true)
    .zIndex(1)
    .metadata({ [NATIVE_KEY]: true, wallId })
    .points([wall.start, wall.end].map(({ x, y }) => ({ x, y })))
    .doubleSided(true)
    .blocking(true)
    .build();
}

const equalNativeShape = (a, b) => [
  "type", "position", "attachedTo", "attenuationRadius", "sourceRadius", "falloff",
  "innerAngle", "outerAngle", "lightType", "points", "doubleSided", "blocking", "zIndex",
].every((key) => JSON.stringify(a?.[key]) === JSON.stringify(b?.[key]));

/** Projects the shared room setup into this participant's private Dynamic Fog scene. */
export async function syncNativeVision(state, playerId, sceneItems, previewAssignment = null) {
  if (!playerId) return;
  const active = previewAssignment || Object.values(state?.assignments || {}).find((entry) => entry.playerId === playerId);
  const wanted = [];
  if (active && active.mode !== "blind") {
    const token = sceneItems.find((item) => item.id === active.tokenId);
    const cells = state?.ambient === "dark"
      ? Number(active.darkvisionCells) || 0
      : Number(active.brightCells) || 0;
    if (token && cells > 0) {
      wanted.push(lightItem({
        id: `vision/${active.tokenId}`,
        name: "Личный обзор · токен",
        position: token.position,
        attachedTo: token.id,
        radius: cells * (Number(state.gridDpi) || 70),
        lightType: "PRIMARY",
      }));
    }

    for (const [sourceId, source] of Object.entries(state?.lights || {})) {
      const sourceItem = sceneItems.find((item) => item.id === sourceId);
      if (!sourceItem || sourceItem.visible === false) continue;
      const radius = Number(source.dimCells || source.brightCells) || 0;
      if (radius <= 0) continue;
      wanted.push(lightItem({
        id: `source/${sourceId}`,
        name: source.name || sourceItem.name || "Источник света",
        position: sourceItem.position,
        attachedTo: sourceItem.id,
        radius: radius * (Number(state.gridDpi) || 70),
        // In darkness the source itself must reveal the fog or a character with zero
        // darkvision would never be able to see a torch. Walls still cast its shadow.
        lightType: state?.ambient === "dark" ? "PRIMARY" : "SECONDARY",
      }));
    }
  }
  for (const [wallId, wall] of Object.entries(state?.walls || {})) {
    if (wall.kind === "door" && wall.open) continue;
    wanted.push(wallItem(wallId, wall));
  }

  const existing = (await OBR.scene.local.getItems()).filter((item) => item.metadata?.[NATIVE_KEY]);
  const wantedById = new Map(wanted.map((item) => [item.id, item]));
  const existingById = new Map(existing.map((item) => [item.id, item]));
  const removeIds = existing.filter((item) => !wantedById.has(item.id)).map((item) => item.id);
  if (removeIds.length) await OBR.scene.local.deleteItems(removeIds);

  const add = [];
  for (const [id, next] of wantedById) {
    const current = existingById.get(id);
    if (!current) add.push(next);
    else if (!equalNativeShape(current, next)) {
      await OBR.scene.local.updateItems([id], (draft) => Object.assign(draft[0], next));
    }
  }
  if (add.length) await OBR.scene.local.addItems(add);
}

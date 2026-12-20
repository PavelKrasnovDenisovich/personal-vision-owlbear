import OBR, { buildCurve } from "@owlbear-rodeo/sdk";
import { version as extensionVersion } from "../package.json";
import { syncNativeVision } from "./native-vision.js";

const EXTENSION_ID = "ru.codex.personal-vision";
const STATE_KEY = `${EXTENSION_ID}/state`;
const TOOL_ID = `${EXTENSION_ID}/gm-tool`;
const MODAL_ID = `${EXTENSION_ID}/vision-mask`;
const PREVIEW_MODAL_ID = `${EXTENSION_ID}/gm-preview`;
const MASK_EFFECT_KEY = `${EXTENSION_ID}/local-mask-effect`;
const LIGHT_GHOST_KEY = `${EXTENSION_ID}/light-ghost`;
const PREVIEW_ACTIVE_KEY = `${EXTENSION_ID}/preview-active`;
const WALL_MODE_ID = `${EXTENSION_ID}/draw-wall`;
const WALL_KIND_KEY = `${EXTENSION_ID}/wall-kind`;
const extensionUrl = (path) => {
  const url = new URL(path, location.href);
  url.searchParams.set("v", extensionVersion);
  return url;
};
async function clearLocalMask() {
  const localItems = await OBR.scene.local.getItems().catch(() => []);
  const maskIds = localItems.filter((item) => item.metadata?.[MASK_EFFECT_KEY]).map((item) => item.id);
  if (maskIds.length) await OBR.scene.local.deleteItems(maskIds).catch(() => {});
}

OBR.onReady(async () => {
  const role = await OBR.player.getRole();
  const playerId = await OBR.player.getId();
  if (role === "GM") {
    let wallPoints = [];
    let lastScreenPoint = null;
    let draftWallId = null;
    const makeDraft = (points, kind, id = crypto.randomUUID()) => buildCurve()
      .id(id)
      .name(kind === "door" ? "Дверь · рисование" : "Стена · рисование")
      .points(points.length > 1 ? points : [points[0], points[0]])
      .fillOpacity(0)
      .strokeColor(kind === "door" ? "#e6a650" : "#d58acd")
      .strokeOpacity(0.9)
      .strokeWidth(4)
      .layer("DRAWING")
      .locked(true)
      .disableHit(true)
      .metadata({ [EXTENSION_ID + "/wall-guide"]: true, draft: true })
      .build();
    await OBR.modal.close(MODAL_ID).catch(() => {});
    await clearLocalMask();
    const localItems = await OBR.scene.local.getItems().catch(() => []);
    const ghostIds = localItems.filter((item) => item.metadata?.[LIGHT_GHOST_KEY]).map((item) => item.id);
    if (ghostIds.length) await OBR.scene.local.deleteItems(ghostIds).catch(() => {});
    await OBR.tool.create({
      id: TOOL_ID,
      icons: [{
        icon: extensionUrl("./eye-icon-v3.svg").href,
        label: "Личный обзор · настройка",
        filter: { roles: ["GM"] },
      }],
      async onClick(context) {
        const metadata = await OBR.tool.getMetadata(TOOL_ID);
        if (metadata?.[PREVIEW_ACTIVE_KEY] || context.metadata?.[PREVIEW_ACTIVE_KEY]) {
          await OBR.tool.setMetadata(TOOL_ID, { [PREVIEW_ACTIVE_KEY]: false });
          const sceneItems = await OBR.scene.items.getItems();
          await syncNativeVision(await OBR.scene.getMetadata(), playerId, sceneItems);
          await clearLocalMask();
          await OBR.popover.open({ id: `${EXTENSION_ID}/manager`, url: extensionUrl("./").href, width: 520, height: 760 });
          await OBR.modal.close(PREVIEW_MODAL_ID).catch(() => {});
          return false;
        }
        OBR.popover.open({ id: `${EXTENSION_ID}/manager`, url: extensionUrl("./").href, width: 520, height: 760 });
        return true;
      },
    });
    await OBR.tool.createMode({
      id: WALL_MODE_ID,
      icons: [{
        icon: extensionUrl("./eye-icon-v3.svg").href,
        label: "Личный обзор · провести стену / дверь",
        filter: { roles: ["GM"] },
      }],
      cursors: [{ cursor: "crosshair", filter: { roles: ["GM"] } }],
      async onToolDragStart(context, event) {
        wallPoints = [event.pointerPosition];
        const kind = context.metadata?.[WALL_KIND_KEY] || "wall";
        const draft = makeDraft(wallPoints, kind);
        draftWallId = draft.id;
        await OBR.scene.local.addItems([draft]);
        lastScreenPoint = event.pointerPosition;
      },
      async onToolDragMove(_, event) {
        if (!wallPoints.length || !lastScreenPoint || wallPoints.length >= 300) return;
        const screenDistance = Math.hypot(event.pointerPosition.x - lastScreenPoint.x, event.pointerPosition.y - lastScreenPoint.y);
        if (screenDistance < 5) return;
        wallPoints.push(event.pointerPosition);
        lastScreenPoint = event.pointerPosition;
        const kind = _.metadata?.[WALL_KIND_KEY] || "wall";
        const next = makeDraft(wallPoints, kind, draftWallId);
        await OBR.scene.local.updateItems([draftWallId], (items) => Object.assign(items[0], next));
      },
      async onToolDragEnd(context, event) {
        if (!wallPoints.length) return;
        const kind = context.metadata?.[WALL_KIND_KEY] || "wall";
        const previous = wallPoints[wallPoints.length - 1];
        if (Math.hypot(event.pointerPosition.x - previous.x, event.pointerPosition.y - previous.y) > 1 && wallPoints.length < 300) wallPoints.push(event.pointerPosition);
        const compactPoints = wallPoints.filter((point, index) => index === 0 || index === wallPoints.length - 1 || Math.hypot(point.x - wallPoints[index - 1].x, point.y - wallPoints[index - 1].y) >= 5);
        const draftId = draftWallId;
        wallPoints = [];
        draftWallId = null;
        lastScreenPoint = null;
        if (compactPoints.length < 2 || Math.hypot(compactPoints.at(-1).x - compactPoints[0].x, compactPoints.at(-1).y - compactPoints[0].y) < 3) {
          if (draftId) await OBR.scene.local.deleteItems([draftId]).catch(() => {});
          OBR.notification.show("Штрих слишком короткий — проведите линию чуть длиннее.");
          return;
        }
        const metadata = await OBR.scene.getMetadata();
        const state = metadata[STATE_KEY] || { ambient: "bright", assignments: {}, lights: {}, walls: {} };
        state.assignments ||= {};
        state.lights ||= {};
        state.walls ||= {};
        const id = crypto.randomUUID();
        state.walls[id] = {
          name: kind === "door" ? "Дверь" : "Стена",
          kind,
          open: false,
          points: compactPoints,
        };
        if (draftId) await OBR.scene.local.deleteItems([draftId]).catch(() => {});
        await OBR.scene.setMetadata({ [STATE_KEY]: state });
        OBR.notification.show(kind === "door" ? "Закрытая дверь добавлена. Управляйте ей из панели расширения." : "Стена добавлена.");
      },
      onToolDragCancel() {
        wallPoints = [];
        if (draftWallId) OBR.scene.local.deleteItems([draftWallId]).catch(() => {});
        draftWallId = null;
        lastScreenPoint = null;
      },
    });
    OBR.scene.items.onChange(async (sceneItems) => {
      try {
        const metadata = await OBR.scene.getMetadata();
        const state = metadata[STATE_KEY];
        if (!state?.lights) return;
        const itemIds = new Set(sceneItems.map((item) => item.id));
        let changed = false;
        for (const [itemId, light] of Object.entries(state.lights)) {
          if (light.marker && !itemIds.has(itemId)) {
            delete state.lights[itemId];
            changed = true;
          }
        }
        if (changed) await OBR.scene.setMetadata({ [STATE_KEY]: state });
      } catch (error) {
        console.warn("Не удалось синхронизировать источники света со сценой", error);
      }
    });
    return;
  }

  await OBR.modal.close(MODAL_ID).catch(() => {});

  const readState = async (incoming) => {
    if (!(await OBR.scene.isReady())) return;
    const metadata = incoming || await OBR.scene.getMetadata();
    const sceneItems = await OBR.scene.items.getItems();
    await clearLocalMask();
    await syncNativeVision(metadata, playerId, sceneItems);
  };

  OBR.scene.onReadyChange((ready) => { if (ready) readState(); });
  OBR.scene.onMetadataChange(readState);
  OBR.scene.items.onChange(() => readState());
  await readState();
});

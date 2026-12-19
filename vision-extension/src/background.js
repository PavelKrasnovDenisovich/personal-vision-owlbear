import OBR from "@owlbear-rodeo/sdk";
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
        const scenePoint = await OBR.viewport.inverseTransformPoint(event.pointerPosition);
        wallPoints = [scenePoint];
        lastScreenPoint = event.pointerPosition;
      },
      async onToolDragMove(_, event) {
        if (!wallPoints.length || !lastScreenPoint) return;
        const screenDistance = Math.hypot(event.pointerPosition.x - lastScreenPoint.x, event.pointerPosition.y - lastScreenPoint.y);
        if (screenDistance < 5) return;
        const scenePoint = await OBR.viewport.inverseTransformPoint(event.pointerPosition);
        wallPoints.push(scenePoint);
        lastScreenPoint = event.pointerPosition;
      },
      async onToolDragEnd(context, event) {
        if (!wallPoints.length) return;
        const kind = context.metadata?.[WALL_KIND_KEY] || "wall";
        const finalPoint = await OBR.viewport.inverseTransformPoint(event.pointerPosition);
        const previous = wallPoints[wallPoints.length - 1];
        if (Math.hypot(finalPoint.x - previous.x, finalPoint.y - previous.y) > 1) wallPoints.push(finalPoint);
        if (wallPoints.length < 2) {
          wallPoints = [];
          lastScreenPoint = null;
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
          points: wallPoints,
        };
        wallPoints = [];
        lastScreenPoint = null;
        await OBR.scene.setMetadata({ [STATE_KEY]: state });
        OBR.notification.show(kind === "door" ? "Закрытая дверь добавлена. Управляйте ей из панели расширения." : "Стена добавлена.");
      },
      onToolDragCancel() {
        wallPoints = [];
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

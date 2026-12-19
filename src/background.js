import OBR, { buildImage } from "@owlbear-rodeo/sdk";
import { syncNativeVision } from "./native-vision.js";

const EXTENSION_ID = "ru.codex.personal-vision";
const STATE_KEY = `${EXTENSION_ID}/state`;
const TOOL_ID = `${EXTENSION_ID}/gm-tool`;
const PREVIEW_MODAL_ID = `${EXTENSION_ID}/gm-preview`;
const PLACE_MODE_ID = `${EXTENSION_ID}/place-light`;
const PLACE_PRESET_KEY = `${EXTENSION_ID}/place-preset`;
const LIGHT_MARKER_KEY = `${EXTENSION_ID}/light-marker`;
const PREVIEW_ACTIVE_KEY = `${EXTENSION_ID}/preview-active`;
const WALL_MODE_ID = `${EXTENSION_ID}/draw-wall`;
const WALL_KIND_KEY = `${EXTENSION_ID}/wall-kind`;
OBR.onReady(async () => {
  const role = await OBR.player.getRole();
  const playerId = await OBR.player.getId();
  if (role === "GM") {
    let wallStart = null;
    await OBR.tool.create({
      id: TOOL_ID,
      icons: [{
        icon: new URL("./eye-icon-v2.svg", location.href).toString(),
        label: "Личный обзор · настройка",
        filter: { roles: ["GM"] },
      }],
      async onClick(context) {
        const metadata = await OBR.tool.getMetadata(TOOL_ID);
        if (metadata?.[PREVIEW_ACTIVE_KEY] || context.metadata?.[PREVIEW_ACTIVE_KEY]) {
          const sceneItems = await OBR.scene.items.getItems();
          await syncNativeVision({ assignments: {}, lights: {}, walls: {} }, playerId, sceneItems);
          await OBR.tool.setMetadata(TOOL_ID, { [PREVIEW_ACTIVE_KEY]: false });
          await OBR.popover.open({ id: `${EXTENSION_ID}/manager`, url: new URL("./", location.href).href, width: 520, height: 760 });
          await OBR.modal.close(PREVIEW_MODAL_ID).catch(() => {});
          return false;
        }
        OBR.popover.open({ id: `${EXTENSION_ID}/manager`, url: new URL("./", location.href).href, width: 520, height: 760 });
        return true;
      },
    });
    await OBR.tool.createMode({
      id: PLACE_MODE_ID,
      icons: [{
        icon: new URL("./eye-icon-v2.svg", location.href).toString(),
        label: "Личный обзор · поставить источник света",
        filter: { roles: ["GM"] },
      }],
      cursors: [{ cursor: "crosshair", filter: { roles: ["GM"] } }],
      onToolClick: async (context, event) => {
        const preset = context.metadata?.[PLACE_PRESET_KEY];
        if (!preset) {
          OBR.notification.show("Сначала выберите профиль света в панели «Личный обзор».");
          return false;
        }
        const dpiValue = Number(await OBR.scene.grid.getDpi());
        const dpi = dpiValue > 0 ? dpiValue : 70;
        const marker = buildImage(
          { width: 12, height: 12, mime: "image/svg+xml", url: new URL("./light-marker.svg", location.href).href },
          { offset: { x: 0, y: 0 }, dpi },
        )
          .name(`Метка света · ${preset.name}`)
          .position(event.pointerPosition)
          .layer("PROP")
          .visible(true)
          .locked(false)
          .disableHit(false)
          .metadata({ [LIGHT_MARKER_KEY]: true })
          .build();

        await OBR.scene.items.addItems([marker]);
        const metadata = await OBR.scene.getMetadata();
        const state = metadata[STATE_KEY] || { ambient: "bright", assignments: {}, lights: {} };
        state.assignments ||= {};
        state.lights ||= {};
        state.lights[marker.id] = {
          name: `Метка света · ${preset.name}`,
          presetName: preset.name,
          brightCells: Number(preset.brightCells) || 0,
          dimCells: Number(preset.dimCells) || 0,
          tint: Boolean(preset.tint),
          marker: true,
        };
        await OBR.scene.setMetadata({ [STATE_KEY]: state });
        OBR.notification.show(`Источник «${preset.name}» добавлен. Повторный щелчок поставит ещё один; Escape отменит размещение.`);
        return false;
      },
    });
    await OBR.tool.createMode({
      id: WALL_MODE_ID,
      icons: [{
        icon: new URL("./eye-icon-v2.svg", location.href).toString(),
        label: "Личный обзор · провести стену / дверь",
        filter: { roles: ["GM"] },
      }],
      cursors: [{ cursor: "crosshair", filter: { roles: ["GM"] } }],
      onToolClick: async (context, event) => {
        const kind = context.metadata?.[WALL_KIND_KEY] || "wall";
        if (!wallStart) {
          wallStart = event.pointerPosition;
          OBR.notification.show(`Начало ${kind === "door" ? "дверного проёма" : "стены"} отмечено. Щёлкните конечную точку.`);
          return false;
        }
        const end = event.pointerPosition;
        if (Math.hypot(end.x - wallStart.x, end.y - wallStart.y) < 3) {
          OBR.notification.show("Точки слишком близко — начните стену заново.");
          wallStart = null;
          return false;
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
          start: { x: wallStart.x, y: wallStart.y },
          end: { x: end.x, y: end.y },
        };
        wallStart = null;
        await OBR.scene.setMetadata({ [STATE_KEY]: state });
        OBR.notification.show(kind === "door" ? "Закрытая дверь добавлена. Откройте её из панели расширения." : "Стена добавлена.");
        return false;
      },
    });
    return;
  }

  const readState = async (incoming) => {
    if (!(await OBR.scene.isReady())) return;
    const metadata = incoming || await OBR.scene.getMetadata();
    const state = metadata?.[STATE_KEY] || { ambient: "bright", assignments: {}, lights: {}, walls: {} };
    state.assignments ||= {};
    state.lights ||= {};
    state.walls ||= {};
    const [sceneItems, gridDpi] = await Promise.all([OBR.scene.items.getItems(), OBR.scene.grid.getDpi()]);
    state.gridDpi = Number(gridDpi) || 70;
    await syncNativeVision(state, playerId, sceneItems);
  };

  OBR.scene.onReadyChange((ready) => { if (ready) readState(); });
  OBR.scene.onMetadataChange(readState);
  OBR.scene.items.onChange(() => readState());
  await readState();
});

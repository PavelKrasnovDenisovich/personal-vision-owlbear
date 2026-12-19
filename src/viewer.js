import OBR from "@owlbear-rodeo/sdk";
import { syncNativeVision } from "./native-vision.js";

const EXTENSION_ID = "ru.codex.personal-vision";
const STATE_KEY = `${EXTENSION_ID}/state`;
const PREVIEW_MODAL_ID = `${EXTENSION_ID}/gm-preview`;
const TOOL_ID = `${EXTENSION_ID}/gm-tool`;
const canvas = document.querySelector("#vision");

document.documentElement.style.cssText = "width:100%;height:100%;margin:0;background:transparent;overflow:hidden";
document.body.style.cssText = "width:100%;height:100%;margin:0;background:transparent;overflow:hidden;pointer-events:none";
canvas.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;display:block;pointer-events:none;opacity:0";

OBR.onReady(async () => {
  const [role, localPlayerId] = await Promise.all([OBR.player.getRole(), OBR.player.getId()]);
  const params = new URLSearchParams(location.search);
  const previewTokenId = params.get("previewToken");
  const previewPlayerId = params.get("previewPlayer");
  const previewAssignment = previewTokenId ? {
    tokenId: previewTokenId,
    playerId: localPlayerId,
    mode: params.get("previewMode") || "limited",
    brightCells: Number(params.get("previewBright")) || 0,
    darkvisionCells: Number(params.get("previewDark")) || 0,
  } : null;
  const isGmPreview = role === "GM" && Boolean(previewAssignment || previewPlayerId);
  const effectivePlayerId = isGmPreview ? (previewPlayerId || localPlayerId) : localPlayerId;

  const sync = async (incoming) => {
    if (!(await OBR.scene.isReady())) return;
    const metadata = incoming || await OBR.scene.getMetadata();
    const state = metadata[STATE_KEY] || { ambient: "bright", assignments: {}, lights: {}, walls: {} };
    state.assignments ||= {};
    state.lights ||= {};
    state.walls ||= {};
    if (previewAssignment && params.get("previewAmbient")) state.ambient = params.get("previewAmbient");
    const [sceneItems, gridDpi] = await Promise.all([OBR.scene.items.getItems(), OBR.scene.grid.getDpi()]);
    state.gridDpi = Number(gridDpi) || 70;
    await syncNativeVision(state, effectivePlayerId, sceneItems, previewAssignment);
  };

  if (isGmPreview) {
    const clearPreview = async () => {
      await syncNativeVision({ assignments: {}, lights: {}, walls: {} }, effectivePlayerId, []);
    };
    document.body.tabIndex = -1;
    document.body.focus({ preventScroll: true });
    window.focus();
    window.addEventListener("keydown", async (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      await clearPreview();
      await OBR.popover.open({ id: `${EXTENSION_ID}/manager`, url: new URL("./", location.href).href, width: 520, height: 760 });
      await OBR.tool.setMetadata(TOOL_ID, { [`${EXTENSION_ID}/preview-active`]: false });
      await OBR.modal.close(PREVIEW_MODAL_ID);
    }, true);
    window.addEventListener("pagehide", clearPreview, { once: true });
  }

  await sync();
  OBR.scene.onMetadataChange(sync);
  OBR.scene.items.onChange(() => sync());
  OBR.scene.onReadyChange((ready) => { if (ready) sync(); });
});

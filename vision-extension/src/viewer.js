import OBR from "@owlbear-rodeo/sdk";
import { version as extensionVersion } from "../package.json";
import { syncNativeVision } from "./native-vision.js";

const EXTENSION_ID = "ru.codex.personal-vision";
const STATE_KEY = `${EXTENSION_ID}/state`;
const PREVIEW_MODAL_ID = `${EXTENSION_ID}/gm-preview`;
const TOOL_ID = `${EXTENSION_ID}/gm-tool`;
const canvas = document.querySelector("#vision");
const extensionUrl = (path) => {
  const url = new URL(path, location.href);
  url.searchParams.set("v", extensionVersion);
  return url;
};

document.documentElement.style.cssText = "width:100%;height:100%;margin:0;background:transparent;overflow:hidden";
document.body.style.cssText = "width:100%;height:100%;margin:0;background:transparent;overflow:hidden;pointer-events:none";
canvas.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;display:block;pointer-events:none;opacity:0";
const inlineExit = document.querySelector("#exit-preview-inline");
inlineExit.style.cssText = "position:fixed;top:14px;left:14px;z-index:2147483647;padding:12px 18px;border:2px solid #8be9e2;border-radius:999px;background:#10262a;color:#fff;font:700 14px system-ui,sans-serif;cursor:pointer;box-shadow:0 4px 20px #000a;pointer-events:auto";

OBR.onReady(async () => {
  const [role, localPlayerId] = await Promise.all([OBR.player.getRole(), OBR.player.getId()]);
  const params = new URLSearchParams(location.search);
  const previewTokenId = params.get("previewToken");
  const previewPlayerId = params.get("previewPlayer");
  const isGmPreview = role === "GM" && Boolean(previewTokenId || previewPlayerId);
  const effectivePlayerId = isGmPreview ? (previewPlayerId || localPlayerId) : localPlayerId;
  const previewAssignment = previewTokenId ? {
    tokenId: previewTokenId,
    mode: params.get("previewMode") || "limited",
    brightCells: Number(params.get("previewBright")) || 0,
    darkvisionCells: Number(params.get("previewDark")) || 0,
  } : null;

  const sync = async (incoming) => {
    if (!(await OBR.scene.isReady())) return;
    const metadata = incoming || await OBR.scene.getMetadata();
    const sceneItems = await OBR.scene.items.getItems();
    const state = metadata[STATE_KEY] || { ambient: "bright", assignments: {}, lights: {}, walls: {} };
    if (previewAssignment && params.get("previewAmbient")) state.ambient = params.get("previewAmbient");
    await syncNativeVision(state, effectivePlayerId, sceneItems, previewAssignment, true).catch((error) => {
      console.warn("Не удалось обновить предпросмотр зрения; попробую ещё раз при следующем изменении сцены", error);
    });
  };

  let syncTimer = null;
  const scheduleSync = (incoming) => {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => sync(incoming), 80);
  };

  const clearPreview = async () => {
    const sceneItems = await OBR.scene.items.getItems().catch(() => []);
    const metadata = await OBR.scene.getMetadata().catch(() => ({}));
    await syncNativeVision(metadata, localPlayerId, sceneItems);
    await OBR.tool.setMetadata(TOOL_ID, { [`${EXTENSION_ID}/preview-active`]: false }).catch(() => {});
    await OBR.modal.close(PREVIEW_MODAL_ID).catch(() => {});
    await OBR.popover.open({ id: `${EXTENSION_ID}/manager`, url: extensionUrl("./").href, width: 520, height: 760 });
  };

  if (isGmPreview) {
    inlineExit.hidden = false;
    inlineExit.addEventListener("click", clearPreview);
  }

  if (isGmPreview) {
    document.body.tabIndex = -1;
    document.body.focus({ preventScroll: true });
    window.focus();
    window.addEventListener("keydown", async (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      await clearPreview();
    }, true);
    window.addEventListener("pagehide", async () => {
      const sceneItems = await OBR.scene.items.getItems().catch(() => []);
      const metadata = await OBR.scene.getMetadata().catch(() => ({}));
      await syncNativeVision(metadata, localPlayerId, sceneItems).catch(() => {});
    }, { once: true });
  }

  OBR.scene.onMetadataChange(scheduleSync);
  OBR.scene.items.onChange(() => scheduleSync());
  OBR.scene.onReadyChange((ready) => { if (ready) scheduleSync(); });
  scheduleSync();
});

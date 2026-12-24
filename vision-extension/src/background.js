import OBR, { buildCurve, MathM } from "@owlbear-rodeo/sdk";
import { version as extensionVersion } from "../package.json";
import { syncNativeVision } from "./native-vision.js";
import { emitSound, resetSounds, SOUNDS, syncSounds } from "./sound.js";
import { beginQuick, controls, syncControls, syncQuick, wallStyle } from "./overlays.js";
import { isPortal, edges, pointsOf, obstructed } from "./geometry.js";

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
const WALL_GUIDE_KEY = `${EXTENSION_ID}/wall-guide`;
const COMMAND = `${EXTENSION_ID}/command`;
const PORTAL = `${EXTENSION_ID}/portal-request`;
const USE_TOOL = `${EXTENSION_ID}/use`;
const extensionUrl = (path) => {
  const url = new URL(path, location.href);
  url.searchParams.set("v", extensionVersion);
  return url;
};
let syncingWallGuides = false;
let wallGuideEditTimer = null;


function buildWallGuide(wallId, wall) {
  const points = wall.points || [wall.start, wall.end];
  return buildCurve()
    .name(wallStyle(wall).name)
    .tension(0)
    .points(points)
    .fillOpacity(0)
    .strokeColor(wallStyle(wall).color)
    .strokeOpacity(0.82)
    .strokeWidth(4)
    .strokeDash(wallStyle(wall).dash)
    .layer("DRAWING")
    .locked(false)
    .disableHit(false)
    .metadata({ [WALL_GUIDE_KEY]: true, wallId })
    .build();
}

async function syncWallGuides(metadata) {
  if (!(await OBR.scene.isReady())) return;
  if (syncingWallGuides) return;
  syncingWallGuides = true;
  try {
    const state = metadata?.[STATE_KEY] || {};
    const walls = state.walls || {};
    const [sceneItems, localItems] = await Promise.all([OBR.scene.items.getItems(), OBR.scene.local.getItems()]);
    const oldLocalGuides = localItems.filter((item) => item.metadata?.[WALL_GUIDE_KEY] && !item.metadata.draft);
    if (oldLocalGuides.length) await OBR.scene.local.deleteItems(oldLocalGuides.map((item) => item.id));
    const guides = sceneItems.filter((item) => item.metadata?.[WALL_GUIDE_KEY] && !item.metadata?.draft);
    const byWallId = new Map();
    for (const item of guides) {
      const wallId = item.metadata.wallId;
      if (!walls[wallId] || item.type !== "CURVE" || byWallId.has(wallId)) {
        await OBR.scene.items.deleteItems([item.id]);
        continue;
      }
      byWallId.set(wallId, item);
    }
    const add = [];
    for (const [wallId, wall] of Object.entries(walls)) {
      const current = byWallId.get(wallId);
      if (!current) add.push(buildWallGuide(wallId, wall));
      else {
        const { name, color: strokeColor, dash: strokeDash } = wallStyle(wall);
        if (current.style.tension !== 0 || current.name !== name || current.style?.strokeColor !== strokeColor || JSON.stringify(current.style?.strokeDash) !== JSON.stringify(strokeDash)) {
          await OBR.scene.items.updateItems([current.id], (items) => {
            items[0].name = name;
            items[0].style.tension = 0;
            items[0].style.strokeColor = strokeColor;
            items[0].style.strokeDash = strokeDash;
          });
        }
      }
    }
    if (add.length) await OBR.scene.items.addItems(add);
  } finally {
    syncingWallGuides = false;
  }
}

async function saveEditedWallGuides(gmPlayerId, sceneItems) {
  if (!(await OBR.scene.isReady())) return;
  if (syncingWallGuides) return;
  const metadata = await OBR.scene.getMetadata();
  const state = metadata[STATE_KEY];
  if (!state?.walls) return;
  let changed = false;
  for (const guide of sceneItems.filter((item) => item.type === "CURVE" && item.metadata?.[WALL_GUIDE_KEY] && !item.metadata?.draft && item.lastModifiedUserId === gmPlayerId)) {
    const wall = state.walls[guide.metadata.wallId];
    if (!wall || guide.points?.length < 2) continue;
    const transform = MathM.fromItem(guide);
    const points = guide.points.map(point => MathM.decompose(MathM.multiply(transform, MathM.fromPosition(point))).position);
    const previous = wall.points || [wall.start, wall.end];
    if (previous.length !== points.length || points.some((point, index) => Math.hypot(point.x - previous[index].x, point.y - previous[index].y) > 0.5)) {
      wall.points = points;
      changed = true;
    }
  }
  if (changed) await OBR.scene.setMetadata({ [STATE_KEY]: state });
}
async function clearLocalMask() {
  const localItems = await OBR.scene.local.getItems().catch(() => []);
  const maskIds = localItems.filter((item) => item.metadata?.[MASK_EFFECT_KEY]).map((item) => item.id);
  if (maskIds.length) await OBR.scene.local.deleteItems(maskIds).catch(() => {});
}

OBR.onReady(async () => {
  const role = await OBR.player.getRole();
  const playerId = await OBR.player.getId();
  const gm = role === "GM";
  let preview = null;
  let pendingRadius = null;
  let previousTool = null;
  async function restoreTool() {
    if (previousTool && previousTool !== USE_TOOL) await OBR.tool.activateTool(previousTool);
    previousTool = null;
  }
  let cellSize = 70;
  let scheduled = false;
  let lastSounds;
  let lastWalls;
  let dirtyGuide = false;
  let lastPositions = new Map();
  let queue = Promise.resolve();
  function enqueue(task) {
    queue = queue.then(task).catch(error => {
      console.warn("Личный обзор", error);
      OBR.notification.show("Не удалось выполнить действие. Проверьте, открыта ли сцена.", "WARNING");
    });
  }
  function openManager() {
    return OBR.popover.open({ id: EXTENSION_ID + "/manager", url: extensionUrl("./").href, width: 520, height: 760 });
  }
  async function finishPreview(reopen = true) {
    if (!preview) return;
    preview = null;
    lastSounds = undefined;
    resetSounds();
    await OBR.tool.setMetadata(TOOL_ID, { [PREVIEW_ACTIVE_KEY]: false }).catch(console.warn);
    await OBR.modal.close(PREVIEW_MODAL_ID).catch(() => {});
    redraw();
    if (reopen) await openManager();
  }
  if (gm) {
    let wallPoints = [];
    let lastScreenPoint = null;
    let draftWallId = null;
    const makeDraft = (points, kind, id = crypto.randomUUID()) => buildCurve()
      .id(id)
      .name(wallStyle({ kind }).name)
      .tension(0)
      .points(points.length > 1 ? points : [points[0], points[0]])
      .fillOpacity(0)
      .strokeColor(wallStyle({ kind }).color)
      .strokeOpacity(0.9)
      .strokeWidth(4)
      .layer("DRAWING")
      .locked(true)
      .disableHit(true)
      .metadata({ [EXTENSION_ID + "/wall-guide"]: true, draft: true })
      .build();
    await OBR.modal.close(MODAL_ID).catch(() => {});
    await OBR.modal.close(PREVIEW_MODAL_ID).catch(() => {});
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
      async onClick() {
        if (preview) await finishPreview();
        else await openManager();
        return false;
      },
    });
    await OBR.tool.setMetadata(TOOL_ID, { [PREVIEW_ACTIVE_KEY]: false }).catch(() => {});
    await OBR.tool.createMode({
      id: WALL_MODE_ID,
      icons: [{
        icon: extensionUrl("./eye-icon-v3.svg").href,
        label: "Личный обзор · стена, дверь или окно",
        filter: { roles: ["GM"], activeTools: [TOOL_ID] },
      }],
      cursors: [{ cursor: "crosshair", filter: { roles: ["GM"] } }],
      async onToolClick(_, event) {
        const portal = controls.get(event.target?.id);
        if (portal) usePortal(portal);
        return false;
      },
      async onToolDragStart(context, event) {
        if (controls.has(event.target?.id)) return;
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
        const next = makeDraft(kind === "wall" ? wallPoints : [wallPoints[0], event.pointerPosition], kind, draftWallId);
        await OBR.scene.local.updateItems([draftWallId], (items) => { if (items[0]) items[0].points = next.points; });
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
        enqueue(async () => {
          const metadata = await OBR.scene.getMetadata();
          const state = metadata[STATE_KEY] || { ambient: "bright", assignments: {}, lights: {}, walls: {} };
          state.assignments ||= {};
          state.lights ||= {};
          state.walls ||= {};
          const id = crypto.randomUUID();
          state.walls[id] = {
            name: kind === "door" ? "Дверь" : kind === "window" ? "Окно" : "Стена",
            kind,
            open: false,
            points: kind === "wall" ? compactPoints : [compactPoints[0], compactPoints.at(-1)],
          };
          if (draftId) await OBR.scene.local.deleteItems([draftId]).catch(() => {});
          await OBR.scene.setMetadata({ [STATE_KEY]: state });
          OBR.notification.show(kind === "wall" ? "Стена добавлена." : "Нажмите на значок у проёма, чтобы открыть или закрыть его.");
        });
      },
      onToolDragCancel() {
        wallPoints = [];
        if (draftWallId) OBR.scene.local.deleteItems([draftWallId]).catch(() => {});
        draftWallId = null;
        lastScreenPoint = null;
      },
    });
    OBR.scene.items.onChange(() => {
      if (dirtyGuide) return;
      dirtyGuide = true;
      wallGuideEditTimer = setTimeout(() => enqueue(async () => {
        dirtyGuide = false;
        await saveEditedWallGuides(playerId, await OBR.scene.items.getItems());
      }), 100);
    });

    OBR.broadcast.onMessage(COMMAND, ({ data, connectionId }) => {
      enqueue(async () => {
        if (!data || connectionId !== await OBR.player.getConnectionId()) return;
        if (data.action === "save") {
          const { field, id, value } = data;
          const state = (await OBR.scene.getMetadata())[STATE_KEY] || { ambient: "bright" };
          if (field === "ambient") state.ambient = value;
          else if (["assignments", "gmReveal", "lights", "walls"].includes(field) && id) {
            state[field] ||= {};
            if (value === null) delete state[field][id];
            else state[field][id] = value;
          } else return;
          await OBR.scene.setMetadata({ [STATE_KEY]: state });
          if (field !== "gmReveal") OBR.notification.show("Настройки сцены сохранены.");
        } else if (data.action === "exit") {
          if (preview?.session === data.session) await finishPreview();
        } else if (data.action === "preview") {
          const url = extensionUrl("./viewer.html");
          url.search = data.search;
          const params = url.searchParams;
          const tokenId = params.get("previewToken");
          const session = crypto.randomUUID();
          params.set("session", session);
          beginQuick(null, redraw);
          preview = {
            session, playerId: params.get("previewPlayer"),
            ambient: params.get("previewAmbient"),
            assignment: tokenId ? {
              tokenId, mode: params.get("previewMode"),
              brightCells: Number(params.get("previewBright")),
              darkvisionCells: Number(params.get("previewDark")),
            } : null,
          };
          lastSounds = undefined;
          resetSounds();
          try {
            await OBR.tool.setMetadata(TOOL_ID, { [PREVIEW_ACTIVE_KEY]: true });
            await OBR.popover.close(EXTENSION_ID + "/manager");
            await OBR.modal.open({ id: PREVIEW_MODAL_ID, url: url.href, fullScreen: true, hideBackdrop: true, hidePaper: true });
          } catch (error) {
            await finishPreview();
            throw error;
          }
        } else if (data.action === "quick") {
          beginQuick(data, redraw);
          await OBR.popover.close(EXTENSION_ID + "/manager");
        } else if (data.action === "emit") {
          await sendSignal(data);
        } else if (data.action === "remove") {
          const sounds = (await OBR.scene.getMetadata())[SOUNDS] || {};
          if (data.id) delete sounds[data.id];
          await OBR.scene.setMetadata({ [SOUNDS]: data.id ? sounds : {} });
        } else if (data.action === "point") {
          previousTool = await OBR.tool.getActiveTool();
          await OBR.tool.activateTool(USE_TOOL);
          await OBR.tool.activateMode(USE_TOOL, USE_TOOL + "/click");
          pendingRadius = data.radiusCells;
          await OBR.popover.close(EXTENSION_ID + "/manager");
          OBR.notification.show("Нажмите на карту в месте звука. Esc отменяет выбор.");
        } else if (data.action === "toggle") {
          await setPortal(data);
        }
      });
    });
    OBR.broadcast.onMessage(PORTAL, ({ data, connectionId }) => {
      enqueue(async () => {
        const party = await OBR.party.getPlayers();
        if (!party.some(p => p.connectionId === connectionId && p.role === "PLAYER")) return;
        await setPortal(data);
      });
    });
    const commands = [
      ["quick", "Быстрый обзор · 5 с", "eye-icon-v3.svg"],
      ["emit", "Издать звук · 8 клеток", "sound.svg"],
    ];
    for (const [action, label, icon] of commands) {
      await OBR.contextMenu.create({
        id: EXTENSION_ID + "/" + action,
        icons: [{ icon: extensionUrl("./" + icon).href, label, filter: {
          roles: ["GM"], min: 1, max: 1, every: [{ key: "type", value: "IMAGE" }],
        } }],
        onClick({ items: [item] }) {
          if (action === "emit") enqueue(() => sendSignal({ sourceId: item.id, radiusCells: 8 }));
          else enqueue(async () => {
            const state = (await OBR.scene.getMetadata())[STATE_KEY];
            if (!state?.assignments?.[item.id]) return OBR.notification.show("Сначала привяжите игрока или выберите радиус в панели.");
            beginQuick({ tokenId: item.id }, redraw);
          });
        },
      });
    }
  } else {
    await OBR.modal.close(MODAL_ID).catch(() => {});
    await clearLocalMask();
  }

  async function sendSignal(data) {
    await emitSound((await OBR.scene.getMetadata())[STATE_KEY] || {}, data);
  }

  async function setPortal(data) {
    const state = (await OBR.scene.getMetadata())[STATE_KEY];
    const wall = state?.walls?.[data?.id];
    if (!isPortal(wall) || typeof data.open !== "boolean" || wall.open === data.open) return;
    wall.open = data.open;
    await OBR.scene.setMetadata({ [STATE_KEY]: state });
    OBR.notification.show(wallStyle(wall).name);
  }

  function usePortal({ id, open }) {
    if (gm) enqueue(() => setPortal({ id, open }));
    else enqueue(async () => {
      if (!(await OBR.party.getPlayers()).some(p => p.role === "GM")) {
        return OBR.notification.show("Для изменения проёма нужен мастер в комнате.", "WARNING");
      }
      await OBR.broadcast.sendMessage(PORTAL, { id, open }, { destination: "REMOTE" });
    });
  }

  // With the ordinary Move tool, selecting a local badge is a single click.
  let selection;
  OBR.player.onChange(player => {
    const key = player.selection?.length === 1 ? player.selection[0] : null;
    if (key === selection) return;
    selection = key;
    const portal = controls.get(key);
    if (!portal || pendingRadius) return;
    OBR.player.deselect([key]).catch(console.warn);
    usePortal(portal);
  });

  // Dedicated click mode also works when selection is disabled by room permissions.
  await OBR.tool.create({
    id: USE_TOOL, defaultMode: USE_TOOL + "/click",
    icons: [{ icon: extensionUrl("./door.svg").href, label: "Открыть или закрыть дверь / окно" }],
  });
  await OBR.tool.createMode({
    id: USE_TOOL + "/click",
    icons: [{ icon: extensionUrl("./door.svg").href, label: "Выбрать проём или точку звука", filter: { activeTools: [USE_TOOL] } }],
    cursors: [{ cursor: "pointer", filter: { activeTools: [USE_TOOL] } }],
    onToolClick(_, event) {
      if (gm && pendingRadius) {
        const radiusCells = pendingRadius;
        pendingRadius = null;
        enqueue(async () => {
          await sendSignal({ radiusCells, point: event.pointerPosition });
          await restoreTool();
        });
      } else {
        const point = event.pointerPosition;
        const distance = p => Math.hypot(p.position.x - point.x, p.position.y - point.y);
        const nearest = [...controls.values()].sort((a, b) => distance(a) - distance(b))[0];
        const target = controls.get(event.target?.id) || (nearest && distance(nearest) < cellSize * 0.6 && nearest);
        if (target) usePortal(target);
        else OBR.notification.show("Нажмите на кнопку у двери или окна.");
      }
      return false;
    },
    onDeactivate() { pendingRadius = null; },
    onKeyDown(_, event) {
      if (event.key === "Escape") { pendingRadius = null; restoreTool(); }
    },
  });

  function redraw() {
    if (scheduled) return;
    scheduled = true;
    enqueue(async () => {
      scheduled = false;
      if (!(await OBR.scene.isReady())) return;
      const [metadata, items, dpi] = await Promise.all([
        OBR.scene.getMetadata(), OBR.scene.items.getItems(), OBR.scene.grid.getDpi(),
      ]);
      cellSize = Number(dpi) || 70;
      const state = metadata[STATE_KEY] || {};
      const effectiveId = preview ? preview.playerId || state.assignments?.[preview.assignment?.tokenId]?.playerId : playerId;
      const viewState = preview?.ambient ? { ...state, ambient: preview.ambient } : state;
      const sounds = JSON.stringify(metadata[SOUNDS] || {});
      if (sounds !== lastSounds) {
        try {
          await syncSounds(metadata[SOUNDS], effectiveId, gm && !preview, cellSize);
          lastSounds = sounds;
        } catch (error) { console.warn("Не удалось обновить отметки звука", error); }
      }
      if (gm) {
        const deletedMarkers = Object.entries(state.lights || {}).filter(([id, light]) =>
          light.marker && !items.some(item => item.id === id));
        if (deletedMarkers.length) {
          for (const [id] of deletedMarkers) delete state.lights[id];
          await OBR.scene.setMetadata({ [STATE_KEY]: state });
        }
        const walls = JSON.stringify(state.walls || {});
        if (walls !== lastWalls) {
          await syncWallGuides(metadata);
          lastWalls = walls;
        }
        // Some clients skip native collisions for zero-radius or blinded tokens.
        // Keep the last valid position when a drag crosses a closed passage or glass.
        const barriers = edges(Object.values(state.walls || {})
          .filter(w => w.kind === "window" || (w.kind === "door" && !w.open))
          .map(w => ({ points: pointsOf(w) })));
        const blocked = new Map();
        const positions = new Map();
        for (const token of items) {
          if (token.type !== "IMAGE" || token.layer !== "CHARACTER") continue;
          const previous = lastPositions.get(token.id);
          if (previous && obstructed(previous, token.position, barriers, true)) {
            blocked.set(token.id, previous);
            positions.set(token.id, previous);
          } else positions.set(token.id, token.position);
        }
        lastPositions = positions;
        if (blocked.size) {
          await OBR.scene.items.updateItems([...blocked.keys()], drafts => {
            for (const token of drafts) token.position = blocked.get(token.id);
          });
          return;
        }
      }
      await syncNativeVision(viewState, effectiveId, items, preview?.assignment, Boolean(preview)).catch(console.warn);
      if (gm) await syncQuick(state, items, cellSize);
      await syncControls(viewState, items, cellSize, effectiveId, gm && !preview, preview?.assignment);
    });
  }
  OBR.scene.onReadyChange(ready => {
    lastWalls = lastSounds = undefined;
    resetSounds();
    lastPositions.clear();
    controls.clear();
    pendingRadius = null;
    clearTimeout(wallGuideEditTimer);
    dirtyGuide = false;
    if (gm) {
      beginQuick(null, redraw);
      if (preview) enqueue(() => finishPreview(false));
    }
    if (ready) redraw();
  });
  OBR.scene.onMetadataChange(redraw);
  OBR.scene.items.onChange(redraw);
  OBR.scene.grid.onChange(redraw);
  redraw();
});

import OBR, { buildCurve } from "@owlbear-rodeo/sdk";
import { listenGif } from "./gif.js";
import { version as extensionVersion } from "../package.json";
import { ambientPhase, lightPhase, stableId, syncNativeVision } from "./native-vision.js";
import { audibleSounds, emitSound, resetSounds, setupAudioPanel, soundBadges, openAudioPanel, SOUNDS, syncHiddenSources, syncSounds } from "./sound.js";
import { beginQuick, quickAmbient, controls, syncControls, syncQuick, wallStyle } from "./overlays.js";
import { DRAWN, RECORD, guides, guideId, sceneState, isPortal } from "./geometry.js";

const EXTENSION_ID = "ru.codex.personal-vision";
const STATE_KEY = `${EXTENSION_ID}/state`;
const TOOL_ID = `${EXTENSION_ID}/gm-tool`;
const MODAL_ID = `${EXTENSION_ID}/vision-mask`;
const PREVIEW_MODAL_ID = `${EXTENSION_ID}/gm-preview`;
const MASK_EFFECT_KEY = `${EXTENSION_ID}/local-mask-effect`;
const LIGHT_GHOST_KEY = `${EXTENSION_ID}/light-ghost`;
const PREVIEW_ACTIVE_KEY = `${EXTENSION_ID}/preview-active`;
const DRAW_TOOL = EXTENSION_ID + "/brush";
const WALL_MODE_ID = `${EXTENSION_ID}/draw-wall`;
const WALL_GUIDE_KEY = `${EXTENSION_ID}/wall-guide`;
const COMMAND = `${EXTENSION_ID}/command`;
const PORTAL = `${EXTENSION_ID}/portal-request`;
const USE_TOOL = `${EXTENSION_ID}/use`;
const extensionUrl = (path) => {
  const url = new URL(path, location.href);
  url.searchParams.set("v", extensionVersion);
  return url;
};
function buildWallGuide(wallId, wall) {
  const points = wall.points || [wall.start, wall.end];
  return buildCurve()
    .name(wallStyle(wall).name)
    .tension(0)
    .points(points)
    .fillOpacity(0)
    .strokeColor(wallStyle(wall).color)
    .strokeOpacity(wallId === "draft" ? 0.82 : 0)
    .strokeWidth(4)
    .strokeDash(wallStyle(wall).dash)
    .layer("DRAWING")
    .visible(wallId !== "draft")
    .locked(false)
    .disableHit(wallId !== "draft")
    .metadata({ [WALL_GUIDE_KEY]: true, wallId })
    .build();
}

// Shared geometry is readable by players. Only the GM has colored editing handles.
async function persistGuides(metadata, items, walls) {
  const present = new Set();
  const updates = {};
  const migrate = [];
  for (const item of guides(items)) {
    const id = guideId(item);
    if (!walls[id]) continue;
    present.add(id);
    if (!item.visible || !item.disableHit || item.style.strokeOpacity !== 0 || item.style.fillOpacity !== 0) migrate.push(item);
    const wall = walls[id];
    const record = { kind: wall.kind || "wall", open: Boolean(wall.open), points: wall.points };
    if (metadata[RECORD + id]?.kind !== record.kind || metadata[RECORD + id]?.open !== record.open ||
        JSON.stringify(metadata[RECORD + id]?.points) !== JSON.stringify(record.points)) updates[RECORD + id] = record;
  }
  const add = [];
  for (const [id, wall] of Object.entries(walls)) {
    if (!present.has(id)) add.push(buildWallGuide(id, wall));
  }
  if (Object.keys(updates).length) await OBR.scene.setMetadata(updates);
  if (migrate.length) await OBR.scene.items.updateItems(migrate, drafts => {
    for (const item of drafts) {
      item.visible = true;
      item.disableHit = true;
      item.style.strokeOpacity = 0;
      item.style.fillOpacity = 0;
    }
  });
  if (add.length) await OBR.scene.items.addItems(add);
}
async function clearLocalMask() {
  const localItems = await OBR.scene.local.getItems().catch(() => []);
  const maskIds = localItems.filter((item) => item.metadata?.[MASK_EFFECT_KEY]).map((item) => item.id);
  if (maskIds.length) await OBR.scene.local.deleteItems(maskIds).catch(() => {});
}

OBR.onReady(async () => {
  listenGif();
  setupAudioPanel();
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
  let blinkTimer, lastPhase;
  let wallCache, guideRevision, editorDirty = true;
  let latestItems, latestMetadata;
  let lastSounds;
  let brushKind = "wall";
  const editorKey = EXTENSION_ID + "/editor";
  const transformStamp = item => stableId(JSON.stringify([item.points, item.position, item.rotation, item.scale]));
  let lastStatus;
  async function syncEditors(shared, walls) {
    const existing = await OBR.scene.local.getItems(i => i.metadata?.[editorKey]);
    const byId = new Map(existing.map(i => [i.id, i]));
    const wanted = new Map();
    const moves = new Map();
    for (const guide of guides(shared)) {
      const wall = walls[guideId(guide)];
      if (!wall) continue;
      const id = stableId(editorKey + guide.id);
      const editor = byId.get(id);
      const sharedStamp = transformStamp(guide);
      // A local edit is pending only if its shared starting transform is still current.
      if (editor && editor.metadata.baseline === sharedStamp && transformStamp(editor) !== sharedStamp) {
        moves.set(guide.id, editor);
        wanted.set(id, editor);
        continue;
      }
      const style = wallStyle(wall);
      wanted.set(id, { ...guide, id, visible: true, locked: false, disableHit: false,
        style: { ...guide.style, strokeOpacity: 0.82, strokeColor: style.color, strokeDash: style.dash },
        metadata: { [editorKey]: guide.id, baseline: sharedStamp }, name: style.name });
    }
    const transform = (draft, source) => {
      for (const key of ["position", "rotation", "scale", "points"]) draft[key] = source[key];
    };
    if (moves.size) await OBR.scene.items.updateItems([...moves.keys()], drafts => {
      for (const draft of drafts) transform(draft, moves.get(draft.id));
    });
    const removed = existing.filter(i => !wanted.has(i.id)).map(i => i.id);
    if (removed.length) await OBR.scene.local.deleteItems(removed);
    const changed = existing.filter(i => {
      const next = wanted.get(i.id);
      return next && (next.metadata.baseline !== i.metadata.baseline || next.name !== i.name);
    });
    if (changed.length) await OBR.scene.local.updateItems(changed, drafts => {
      for (const draft of drafts) {
        const next = wanted.get(draft.id);
        transform(draft, next);
        Object.assign(draft, { metadata: next.metadata, style: next.style, name: next.name });
      }
    });
    const added = [...wanted.values()].filter(i => !byId.has(i.id));
    if (added.length) await OBR.scene.local.addItems(added);
  }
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
  OBR.scene.onReadyChange(ready => {
    clearTimeout(blinkTimer);
    lastPhase = undefined;
    latestItems = latestMetadata = wallCache = guideRevision = undefined;
    editorDirty = true;
    lastSounds = undefined;
    resetSounds();
    lastStatus = undefined;
    controls.clear();
    pendingRadius = null;
    if (gm) {
      beginQuick(null, redraw);
      if (preview) enqueue(() => finishPreview(false));
    }
    if (ready) redraw();
  });
  OBR.broadcast.onMessage(EXTENSION_ID + "/ambient-refresh", () => { latestMetadata = undefined; redraw(); });
  OBR.scene.onMetadataChange(metadata => { latestMetadata = metadata; wallCache = undefined; redraw(); });
  OBR.scene.items.onChange(items => { latestItems = items; redraw(); });
  OBR.scene.grid.onChange(redraw);
  redraw();
  if (gm) {
    let editorSnapshot;
    OBR.scene.local.onChange(local => {
      const snapshot = JSON.stringify(local.filter(i => i.metadata?.[editorKey]).map(i => [i.id, i.lastModified || i.points, i.position, i.rotation, i.scale]));
      if (snapshot !== editorSnapshot) { editorSnapshot = snapshot; editorDirty = true; redraw(); }
    });
    let stroke;
    function cancelStroke() {
      const previous = stroke;
      stroke = null;
      previous?.interaction?.[1]();
    }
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
    await OBR.tool.create({ id: DRAW_TOOL, defaultMode: WALL_MODE_ID, icons: [{ icon: extensionUrl("./eye-icon-v3.svg").href, label: "Кисть стен и проёмов", filter: { roles: ["GM"] } }] });
    await OBR.tool.createMode({
      id: WALL_MODE_ID,
      icons: [{
        icon: extensionUrl("./eye-icon-v3.svg").href,
        label: "Личный обзор · стена, дверь или окно",
        filter: { roles: ["GM"], activeTools: [DRAW_TOOL] },
      }],
      cursors: [{ cursor: "crosshair", filter: { roles: ["GM"] } }],
      async onToolClick(_, event) {
        const portal = controls.get(event.target?.id);
        if (portal) usePortal(portal);
        return false;
      },
      async onToolDragStart(context, event) {
        cancelStroke();
        const kind = brushKind;
        const point = { ...event.pointerPosition };
        const current = { kind, points: [point], interaction: null };
        stroke = current;
        const guide = buildWallGuide("draft", { kind, points: [point, point] });
        guide.metadata = {};
        try {
          const interaction = await OBR.interaction.startItemInteraction(guide);
          if (stroke !== current) return interaction[1]();
          current.interaction = interaction;
          interaction[0](draft => { draft.points = [...current.points, current.points.at(-1)]; });
        } catch (error) { console.warn("Черновик стены", error); }
      },
      onToolDragMove(_, event) {
        if (!stroke) return;
        const point = { ...event.pointerPosition };
        const previous = stroke.points.at(-1);
        if (Math.hypot(point.x - previous.x, point.y - previous.y) < 3) return;
        if (stroke.kind !== "wall") stroke.points.splice(1);
        if (stroke.points.length >= 240) stroke.points = stroke.points.filter((_, i) => i % 2 === 0);
        stroke.points.push(point);
        stroke.interaction?.[0](draft => { draft.points = [...stroke.points]; });
      },
      onToolDragEnd(_, event) {
        if (!stroke) return;
        const { kind, points } = stroke;
        const end = { ...event.pointerPosition };
        if (kind !== "wall") points.splice(1);
        points.push(end);
        cancelStroke();
        if (!points.some(p => Math.hypot(p.x - points[0].x, p.y - points[0].y) >= 2)) return;
        enqueue(async () => {
          const wall = { kind, points: points.filter((p, i) => !i || p.x !== points[i-1].x || p.y !== points[i-1].y), open: false };
          const guide = buildWallGuide("new", wall);
          guide.metadata = { [DRAWN]: { kind, open: false } };
          await OBR.scene.items.addItems([guide]);
          await OBR.scene.setMetadata({ [RECORD + guide.id]: wall });
          if (!(await OBR.scene.fog.getFilled())) await OBR.scene.fog.setFilled(true);
          redraw();
          OBR.notification.show("Добавлено на карту · " + wallStyle(wall).name);

        });
      },
      onToolDragCancel: cancelStroke,
      onDeactivate: cancelStroke,
    });
    OBR.broadcast.onMessage(COMMAND, ({ data, connectionId }) => {
      enqueue(async () => {
        if (!data || connectionId !== await OBR.player.getConnectionId()) return;
        if (data.action === "draw" && ["door", "window", "wall"].includes(data.kind)) {
          brushKind = data.kind;
          await OBR.tool.activateTool(DRAW_TOOL);
          await OBR.tool.activateMode(DRAW_TOOL, WALL_MODE_ID);
          await OBR.popover.close(EXTENSION_ID + "/manager");
        } else if (data.action === "save") {
          const { field, id, value } = data;
          const state = (await OBR.scene.getMetadata())[STATE_KEY] || { ambient: "bright" };
          if (field === "walls" && value === null) {
            const matching = guides(await OBR.scene.items.getItems()).filter(item => guideId(item) === id);
            if (matching.length) await OBR.scene.items.deleteItems(matching.map(item => item.id));
            if (state.walls) delete state.walls[id];
            await OBR.scene.setMetadata({ [STATE_KEY]: state, [RECORD + id]: null });
            return;
          }
          if (field === "ambient") { state.ambient = value; state.ambientStart = Date.now(); }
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
          pendingRadius = { radiusCells: data.radiusCells, clip: data.clip };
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
    if (!data?.id || typeof data.open !== "boolean") return;
    const guide = guides(await OBR.scene.items.getItems()).find(item => guideId(item) === data.id);
    const metadata = await OBR.scene.getMetadata();
    const record = metadata[RECORD + data.id] || metadata[STATE_KEY]?.walls?.[data.id];
    if (guide && isPortal(guide.metadata[DRAWN] || record)) {
      await OBR.scene.items.updateItems([guide], ([item]) => {
        const barrier = { ...(item.metadata[DRAWN] || record), open: data.open };
        if (item.metadata[DRAWN]) item.metadata[DRAWN] = { kind: barrier.kind, open: barrier.open };
        const style = wallStyle(barrier);
        item.name = style.name;
        item.style.strokeColor = style.color;
        item.style.strokeDash = style.dash;
      });
      if (record) {
        const changes = { [RECORD + data.id]: { ...record, open: data.open } };
        if (metadata[STATE_KEY]?.walls?.[data.id]) {
          const state = metadata[STATE_KEY];
          state.walls[data.id].open = data.open;
          changes[STATE_KEY] = state;
        }
        await OBR.scene.setMetadata(changes);
      }
      return;
    }
    const state = metadata[STATE_KEY];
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
    if (soundBadges.has(key)) {
      void OBR.player.deselect([key]).catch(console.warn);
      void openAudioPanel(soundBadges.get(key));
      return;
    }
    const portal = controls.get(key);
    if (!portal || pendingRadius) return;
    OBR.player.deselect([key]).catch(console.warn);
    usePortal(portal);
  });

  if (!gm) await OBR.tool.create({
    id: EXTENSION_ID + "/audio", icons: [{ icon: extensionUrl("./sound.svg").href, label: "Включить звук" }],
    onClick() { void openAudioPanel(); return false; }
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
        const options = pendingRadius;
        pendingRadius = null;
        enqueue(async () => {
          await sendSignal({ ...options, point: event.pointerPosition });
          await restoreTool();
        });
      } else {
        const point = event.pointerPosition;
        if (soundBadges.has(event.target?.id)) { void openAudioPanel(soundBadges.get(event.target.id)); return false; }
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
        latestMetadata || OBR.scene.getMetadata(), latestItems || OBR.scene.items.getItems(), OBR.scene.grid.getDpi(),
      ]);
      cellSize = Number(dpi) || 70;
      const revision = JSON.stringify(guides(items).map(i => [i.id, i.lastModified || [i.points,i.metadata], i.position, i.rotation, i.scale]));
      const wallsChanged = !wallCache || revision !== guideRevision;
      if (wallsChanged) {
        wallCache = sceneState(metadata[STATE_KEY], items, metadata);
        guideRevision = revision;
      }
      const frameTime = Date.now();
      const saved = metadata[EXTENSION_ID + "/ambient"];
      const base = metadata[STATE_KEY] || {};
      const state = { ...wallCache, frameTime, ambient: saved?.mode || base.ambient || "bright",
        ambientStart: saved?.start ?? base.ambientStart };

      clearTimeout(blinkTimer);
      const scenePhase = ambientPhase(state.ambient, state.ambientStart, frameTime);
      const viewPhase = ambientPhase(preview?.ambient || state.ambient, state.ambientStart, frameTime);
      const quickPhase = ambientPhase(quickAmbient(), state.ambientStart, frameTime);
      let next = Math.min(scenePhase.next, viewPhase.next, quickPhase.next);
      if (gm && Number.isFinite(scenePhase.next)) {
        const phaseKey = state.ambientStart + "/" + scenePhase.next;
        if (phaseKey !== lastPhase) {
          lastPhase = phaseKey;
          void OBR.broadcast.sendMessage(EXTENSION_ID + "/ambient-refresh", {}, { destination: "REMOTE" }).catch(console.warn);
        }
      }
      state.ambient = scenePhase.ambient;
      for (const profile of Object.values(state.lights || {}))
        next = Math.min(next, lightPhase(profile, frameTime).next);
      if (Number.isFinite(next)) blinkTimer = setTimeout(redraw, Math.max(1, next - Date.now()));
      const effectiveId = preview ? preview.playerId || state.assignments?.[preview.assignment?.tokenId]?.playerId : playerId;
      const viewState = { ...state, ambient: viewPhase.ambient };
      const listener = preview?.assignment || Object.values(state.assignments || {}).find(a => a.playerId === effectiveId);
      const audible = audibleSounds(metadata[SOUNDS], items, listener, effectiveId, gm && !preview, cellSize);
      const sounds = JSON.stringify([cellSize, audible]);
      if (sounds !== lastSounds) {
        try {
          await syncSounds(audible, effectiveId, gm && !preview, cellSize);
          lastSounds = sounds;
        } catch (error) { console.warn("Не удалось обновить отметки звука", error); }
      }
      if (gm) {
        if (metadata[SOUNDS]) await syncHiddenSources(metadata[SOUNDS], items);
        const deletedMarkers = Object.entries(state.lights || {}).filter(([id, light]) =>
          light.marker && !items.some(item => item.id === id));
        if (deletedMarkers.length) {
          for (const [id] of deletedMarkers) delete state.lights[id];
          await OBR.scene.setMetadata({ [STATE_KEY]: { ...metadata[STATE_KEY], lights: state.lights } });
        }
        if (wallsChanged) await persistGuides(metadata, items, state.walls);
        if (wallsChanged || editorDirty) {
          editorDirty = false;
          try { await syncEditors(items, state.walls); }
          catch (error) { editorDirty = true; throw error; }
        }
      }
      const results = await Promise.allSettled([
        syncNativeVision(viewState, effectiveId, items, preview?.assignment, Boolean(preview)),
        syncControls(viewState, items, cellSize, effectiveId, gm && !preview, preview?.assignment),
        ...(gm ? [syncQuick(state, items, cellSize)] : []),
      ]);
      if (!gm) {
        const assignment = Object.values(state.assignments || {}).find(a => a.playerId === playerId);
        const status = { version: extensionVersion, tokenId: assignment?.tokenId || null,
          walls: Object.keys(state.walls).length, portals: controls.size,
          ok: results.every(r => r.status === "fulfilled") };
        const serialized = JSON.stringify(status);
        if (serialized !== lastStatus) {
          await OBR.player.setMetadata({ [EXTENSION_ID + "/client-status"]: status });
          lastStatus = serialized;
        }
      }
      for (const result of results) if (result.status === "rejected") throw result.reason;
    });
  }

});

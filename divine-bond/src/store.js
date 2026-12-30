import OBR from "@owlbear-rodeo/sdk";
import { change, key, getSlot } from "./model.js";

export const demo = !OBR.isAvailable;
const storageKey = "astral-children.v1";
const cast = ["Настя", "Артур", "Лира"].map((name, i) => ({name, role: "PLAYER", id: "demo-" + i}));
export const actor = { role: "", id: "", party: [] };
let metadata = {};
const read = async () => demo ? JSON.parse(localStorage.getItem(storageKey) || "{}") : OBR.room.getMetadata();
export const slot = i => getSlot(metadata, i);
export function impersonate(id) {
  if (!demo) return;
  Object.assign(actor, cast.find(u => u.id === id) || {role: "GM", id: "demo-gm", name: "Мастер"});
}

export function connect(render, fail) {
  function receive(next) {
    const changed = [0,1,2].some(i => (actor.role === "GM" ||
      [slot(i).gm.owner, getSlot(next, i).gm.owner].includes(actor.id)) &&
      [true,false].some(gm => JSON.stringify(metadata[key(i,gm)]) !== JSON.stringify(next[key(i,gm)])));
    metadata = next;
    if (changed) render();
  }
  if (demo) {
    actor.party = cast;
    impersonate("");
    read().then(data => {metadata = data; render()}).catch(fail);
    window.addEventListener("storage", event => {
      if (event.key === storageKey) read().then(receive).catch(fail);
    });
    return;
  }
  OBR.onReady(async () => {
    try {
      const [role, id, name, party] = await Promise.all([
        OBR.player.getRole(), OBR.player.getId(), OBR.player.getName(), OBR.party.getPlayers()
      ]);
      Object.assign(actor, {role, id, name, party});
      OBR.room.onMetadataChange(receive);
      OBR.party.onChange(players => {
        actor.party = players;
        if (actor.role === "GM") render();
      });
      OBR.player.onChange(player => {
        if (actor.id !== player.id || actor.role !== player.role || actor.name !== player.name) {
          Object.assign(actor, {id: player.id, role: player.role, name: player.name});
          render();
        }
      });
      metadata = await read();
      render();
    } catch (error) { fail(error); }
  });
}

export async function save(i, action, data) {
  const expected = slot(i);
  const fresh = await read();
  const actual = getSlot(fresh, i);
  metadata = fresh;
  if (expected.gm.id !== actual.gm.id || expected.gm.owner !== actual.gm.owner ||
      JSON.stringify(expected.p) !== JSON.stringify(actual.p)) {
    throw new Error("Связь изменилась в другом окне. Проверьте её и повторите выбор.");
  }
  const patch = change(fresh, actor, i, action, data);
  if (demo) localStorage.setItem(storageKey, JSON.stringify({...fresh, ...patch}));
  else await OBR.room.setMetadata(patch);
  metadata = {...metadata, ...patch};
}

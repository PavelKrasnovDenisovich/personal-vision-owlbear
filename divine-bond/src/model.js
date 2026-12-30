import { forms, natures, powers, tones, encounter } from "./lore.js";

export const slots = [0, 1, 2];
export const key = (i, gm) => "ru.astral.children/" + (gm ? "keeper-" : "child-") + i;
export function getSlot(metadata, i) {
  const gm = metadata[key(i, true)] ?? { id: "", owner: "", energy: 2, love: 0, rest: 0 };
  const saved = metadata[key(i, false)];
  const p = saved && gm.id && saved.id === gm.id
    ? saved : { id: gm.id, step: 0, learned: [], cared: -1 };
  return {
    gm, p, energy: gm.energy - p.learned.reduce((sum, j) => sum + powers(p)[j].cost, 0),
    bond: Math.min(5, gm.love + (p.love || 0))
  };
}

function check(ok, message = "Данные изменились. Проверьте выбор ещё раз.") {
  if (!ok) throw new Error(message);
}
function pick(list, index) {
  check(Number.isInteger(index) && index >= 0 && index < list.length);
  return index;
}
function short(value, max) {
  return String(value ?? "").trim().slice(0, max);
}
export function change(metadata, actor, i, action, data = {}) {
  pick(slots, i);
  const state = getSlot(metadata, i);
  const { gm, p, energy, bond } = state;
  const master = actor.role === "GM";
  const set = patch => ({ [key(i, master)]: { ...(master ? gm : p), ...patch } });
  if (master) {
    switch (action) {
      case "assign": {
        const player = actor.party.find(u => u.id === data.owner && u.role === "PLAYER");
        check(player, "Игрок вышел из комнаты.");
        check(!gm.owner && !slots.some(j => getSlot(metadata, j).gm.owner === player.id), "У игрока уже есть яйцо.");
        return set({ id: gm.id || crypto.randomUUID(), owner: player.id, player: short(player.name, 50) });
      }
      case "release": return set({ owner: "", player: "" });
      case "reset": return set({ id: crypto.randomUUID(), rest: 0, energy: 2, love: 0 });
      case "energy": check(gm.energy < 99); return set({energy: gm.energy + 1});
      case "love": check(bond < 5); return set({love: gm.love + 1});
      case "rest": check(p.cared === gm.rest); return set({rest: gm.rest + 1});
    }
    throw new Error("Это выбор носителя.");
  }
  check(actor.role === "PLAYER" && actor.id && actor.id === gm.owner, "Яйцо не назначено вам.");
  switch (action) {
    case "hatch": check(!p.step); return set({step: 1});
    case "back": check(p.step === 2 || p.step === 3); return set({step: p.step - 1});
    case "form":
      check(p.step === 1);
      return set({step: 2, form: pick(forms, data.form), look: forms[data.form].looks[0], stat: 0});
    case "appearance": case "edit":
      check(p.step === (action === "edit" ? 4 : 2) && forms[p.form].looks.includes(data.look));
      check(Number.isInteger(data.score) && data.score >= 1 && data.score <= 30, "Значение характеристики от 1 до 30.");
      check(Number.isInteger(data.prof) && (data.prof === 0 || data.prof >= 2 && data.prof <= 6));
      return set({step: action === "edit" ? 4 : 3, name: short(data.name, 24), note: short(data.note, 120), look: data.look,
        tone: pick(tones, data.tone), stat: pick(forms[p.form].stats, data.stat), score: data.score, prof: data.prof});
    case "nature":
      check(p.step === 3);
      return set({step: 4, nature: pick(natures, data.nature)});
    case "learn": {
      check(p.step === 4);
      const list = powers(p);
      const j = pick(list, data.power);
      check(j && !p.learned.includes(j) && list[j].needs.every(x => p.learned.includes(x)));
      check(energy >= list[j].cost, "Пока не хватает энергии.");
      return set({learned: [...p.learned, j]});
    }
    case "care": {
      check(p.step === 4 && p.cared !== gm.rest);
      const die = Math.floor(Math.random()*20)+1;
      const total = die + Math.floor((p.score-10)/2) + p.prof;
      const gain = Math.min(5-bond, total>=15 ? 2 : 1);
      return set({cared: gm.rest, care: pick(encounter(p,gm).care, data.care),
        love: (p.love || 0) + gain, roll: {die,total,gain}});
    }
    default: throw new Error("Действие недоступно.");
  }
}

export function bonus(p) {
  const mod = Math.floor((p.score - 10) / 2);
  const signed = n => (n >= 0 ? "+" : "−") + Math.abs(n);
  return [signed(mod), signed(mod + p.prof)];
}

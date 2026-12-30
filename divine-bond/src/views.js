import { forms, natures, looks, powers, stages, tones, encounter } from "./lore.js";
import { bonus, slots } from "./model.js";
import { actor, demo, slot } from "./store.js";

export const esc = text => String(text ?? "").replace(/[&<>"']/g, c =>
  ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"})[c]);
const roman = ["I", "II", "III"];
const mark = '<span class="star" aria-hidden="true">✦</span>';
const paths = {
  crown: "M3 6l5 4 4-7 4 7 5-4-2 12H5z M6 21h12",
  heart: "M12 21S2 14 2 8a5 5 0 0 1 10-1 5 5 0 0 1 10 1c0 6-10 13-10 13Z",
  gem: "M12 1 4 12l8 11 8-11z M4 12h16M12 1v22",
  tree: "m12 2 3 3-3 3-3-3z M12 8v7m-7 2v-5h14v5M2 19l3-3 3 3-3 3z M16 19l3-3 3 3-3 3z",
  person: "M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 1 0 0 9M4 21a8 7 0 0 1 16 0",
  egg: "M12 2C8 2 4 11 4 14a8 8 0 0 0 16 0C20 11 16 2 12 2ZM12 7l1 5 4 1-4 1-1 5-1-5-4-1 4-1z"
};
const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
export const art = (index = 0, tone = 0) => {
  // The atlas has uneven row heights. Keep a narrow inset at the horizontal seams.
  const row = Math.floor(index / 3);
  return `<span aria-hidden="true" class="art row${row} tone${tone}" style="--x:${index % 3 * 50}%"></span>`;
};
const title = (a,b,c="") => `<div class="title"><div class="kicker">${mark} ${a} ${mark}</div><h1>${b}</h1>${c ? `<p>${c}</p>` : ""}</div>`;
const option = (id, name, selected) => `<option value="${esc(id)}" ${id === selected ? "selected" : ""}>${esc(name)}</option>`;
const button = (cmd, label, value = "", cls = "", disabled = false) =>
  `<button type="button" class="${cls}" data-cmd="${cmd}" data-value="${esc(value)}" ${disabled?"disabled":""}>${label}</button>`;
export function header() {
  const gm = actor.role === "GM";
  return `<header><div class="brand">${icon("egg")}Дети Астрала</div>
    ${demo ? `<label class="demo">Демо <select id="demo" aria-label="Роль в демо">${option("demo-gm","Мастер",actor.id)}${actor.party.map(u=>option(u.id, u.name, actor.id)).join("")}</select></label>`
    : `<div class="identity">${icon(gm?"crown":"person")}${gm ? "Мастер" : esc(actor.name)}</div>`}</header>`;
}
const childName = p => esc(p.name || looks[p.look] || "Яйцо");
const ownerName = gm => esc(actor.party.find(u => u.id === gm.owner)?.name || gm.player);
function assignment(i, choices, selected) {
  const {p, gm, bond, energy} = slot(i);
  const known = p.step === 4;
  const chosen = choices.find(u=>u.id===selected);
  return `<article class="card keeper" data-slot="${i}">
    <div class="kicker">Яйцо ${roman[i]}</div>
    <div class="halo">${art(known ? p.look : 0, known ? p.tone : [0,2,1][i])}</div>
    <h2>${known ? childName(p) : gm.owner ? ownerName(gm) : "Без носителя"}</h2>
    <p class="state">${known ? (gm.owner ? ownerName(gm)+" · " : "")+ forms[p.form].name : p.step ? stages[p.step] : gm.owner ? "Ждёт прикосновения" : "Свободно"}</p>
    ${gm.owner ? `
      ${known ? `<div class="resources">${icon("gem")} ${energy} энергии ${icon("heart")} ${bond}/5</div>` : ""}
      ${demo ? button("play", "Открыть за игрока →", gm.owner, "primary") : ""}
      ${button("manage", "Управление", i, "secondary")}` :
      `<select class="choice" aria-label="Носитель яйца ${roman[i]}" ${choices.length ? "" : "disabled"}>
        <option value="">${choices.length?"Выберите игрока":"Нет свободных игроков"}</option>
        ${choices.map(u=>option(u.id,u.name,selected)).join("")}</select>
        ${button("assign","Назначить",i,"primary",!chosen)}
        ${p.step ? button("manage","Управление",i,"plain") : ""}`}
  </article>`;
}
export function master(selected) {
  const choices = actor.party.filter(u=>u.role === "PLAYER" && !slots.some(i=>slot(i).gm.owner===u.id));
  const n = slots.filter(i=>slot(i).gm.owner).length;
  return title("Хранитель яиц", "Выберите носителей", "Назначьте каждому игроку по яйцу. Облик божества определится при первом касании.") +
    `<div class="grid">${slots.map(i=>assignment(i,choices,selected[i])).join("")}</div>
    <div class="foot">${mark} Связано яиц · ${n} из 3 ${mark}</div>
    ${!actor.party.some(u=>u.role==="PLAYER") ? "<p>Игроки появятся в списке, когда войдут в комнату.</p>" : ""}`;
}

export function manage(i, confirm) {
  const {p, gm, bond, energy} = slot(i);
  return button("home","← Все яйца","","plain") +
    title("Яйцо "+roman[i],gm.owner ? ownerName(gm) : "Без носителя", stages[p.step]) +
    `<section class="card manage">
    ${p.step===4 ? `<div class="summary">${art(p.look,p.tone)}<div><h2>${childName(p)}</h2>
      <p>${forms[p.form].name} · ${looks[p.look]} · ${natures[p.nature].name}</p>
      <p>${esc(p.note)}</p><p>${powers(p).filter((_,j)=>!j||p.learned.includes(j)).map(node=>node.title).join(" · ")}</p></div></div>` : ""}
    <div class="line"><span>${icon("gem")} Энергия · ${energy}</span>${button("energy","+1 за задание",i,"secondary",gm.energy>=99)}</div>
    <div class="line"><span>${icon("heart")} Привязанность · ${bond}/5</span>${button("love","+1 за отыгрыш",i,"secondary",bond>=5)}</div>
    <div class="line"><span>${p.cared===gm.rest?"Забота проявлена":p.step===4?"Забота доступна":"Забота доступна после рождения"}</span>${button("rest","Новый привал",i,"secondary",p.cared!==gm.rest)}</div>
    ${confirm ? `<p>${confirm==="reset"?"Обнулить развитие и вернуть яйцо в исходное состояние? Носитель сохранится.":"Отвязать носителя? Следующий игрок продолжит с тем же существом."}</p>
      <div class="actions">${button("cancel","Отмена","","plain")}${button(confirm,"Подтвердить",i,"danger")}</div>`
    : `<div class="actions">${gm.owner?button("confirm","Отвязать игрока","release","plain"):""}${button("confirm","Сбросить яйцо","reset","danger")}</div>`}
    </section>`;
}
export function waiting() {
  return `<div class="waiting">${art(0)}${title("Связь не установлена","Ожидание яйца","Мастер назначит вам яйцо. Оставьте это окно открытым, чтобы сразу увидеть его.")}</div>`;
}
export function egg(i) {
  return title("Яйцо "+roman[i]+" · Первое касание", "Пробуждение", "Сквозь скорлупу вы чувствуете слабый пульс. Он подстраивается под ваш.") +
    `<div class="altar"><div class="orbit"></div><button id="hold" aria-label="Удерживайте яйцо три секунды">
    <span class="piece left">${art(0,[0,2,1][i])}</span><span class="piece right">${art(0,[0,2,1][i])}</span>
    <svg viewBox="0 0 100 100" class="cracks" aria-hidden="true">
      <path pathLength="1" d="M50 47 42 39 47 34 39 26 44 20 41 12M42 39 35 40 27 34"/>
      <path pathLength="1" d="M50 47 56 56 48 62 54 74 47 79 50 96M54 74 65 71 74 78"/>
      <path pathLength="1" d="M50 47 65 44 66 36 76 32M48 62 33 65 26 58 20 61"/>
    </svg></button></div>
    <div class="ritual"><h2 id="hint">Коснитесь яйца и удерживайте</h2>
    <progress id="progress" max="100" value="0" aria-label="Пробуждение"></progress>
    <p>Удерживайте 3 секунды мышью, пальцем или клавишей пробела.</p></div>`;
}
export function chooseForm() {
  return title("Шаг 1 из 3 · Форма", "Как оно будет жить?", "Скорлупа рассыпается. Что-то тёплое тянется к вам, ещё не зная своей формы.") +
    `<div class="grid">${forms.map((f,i)=>`<button class="card form" data-cmd="form" data-value="${i}">
      ${art(f.looks[0])}<h2>${f.name}</h2><strong>${f.subtitle}</strong><p>${f.intro}</p>
      <div class="stat">${f.stats.join(" / ")}<br>${f.skill}</div>
      <span class="link">Выбрать →</span></button>`).join("")}</div>`;
}

export function appearance(p) {
  const f = forms[p.form];
  const edit = p.step === 4;
  return title((edit ? "" : "Шаг 2 из 3 · ")+f.name, edit ? "Облик и характеристики" : "Придайте ему облик") +
    `<form id="appearance" class="split">
      <section class="card portrait"><div id="preview">${art(p.look,p.tone)}</div>
        <div class="wrap">${f.looks.map(j=>`<label class="chip"><input type="radio" name="look" value="${j}" ${j===p.look?"checked":""}>${looks[j]}</label>`).join("")}</div>
        <div class="swatches">${tones.map((tone,i)=>`<label class="swatch tone${i}" title="${tone}"><input type="radio" name="tone" aria-label="${tone}" value="${i}" ${i===(p.tone||0)?"checked":""}></label>`).join("")}</div>
        <label>Имя<input name="name" maxlength="24" placeholder="Можно оставить без имени" value="${esc(p.name)}"></label>
        <label>Особые приметы<input name="note" maxlength="120" placeholder="${["Два хвоста, ветвистые рога","Мерцает в такт сердцу","Левая рука, чешуя до плеча"][p.form]}" value="${esc(p.note)}"></label>
      </section>
      <section class="card params"><div class="kicker">Характеристики носителя</div><h2>${f.skill}</h2><p>${f.why}</p>
        <div class="fields"><label>Характеристика<select name="stat">${f.stats.map((s,i)=>option(i,s,p.stat)).join("")}</select></label>
        <label>Значение<input name="score" type="number" min="1" max="30" required value="${p.score??14}"></label></div>
        <label>Бонус владения навыком<select name="prof">${[0,2,3,4,5,6].map(n=>option(n,n?"+"+n:"Нет владения",p.prof??0)).join("")}</select></label>
        <div id="calculation">${calculate({...p,score:p.score??14,prof:p.prof??0})}</div>
        <p class="small">Для проверок связи в этой кампании. Возьмите значения из листа героя.</p>
        <div class="actions">${button(edit?"cancel":"back","← Назад","","plain")}<button class="primary">${edit?"Сохранить":"К природе →"}</button></div>
      </section>
    </form>`;
}
export function calculate(p) {
  const [mod,total] = bonus(p);
  return `<div>Модификатор <b>${mod}</b></div><div>Проверка связи <b>1к20 ${total}</b></div>`;
}
export function nature(p) {
  return title("Шаг 3 из 3 · Природа", "Какой дар пробудится?", "Выберите первую силу. Менять природу после рождения можно только сбросом яйца у мастера.")+
    `<div class="grid">${natures.map((n,i)=>`<button class="card form" data-cmd="nature" data-value="${i}">
      ${art(p.look, p.tone)}<h2>${n.name}</h2><strong>${n.gift[0]}</strong><p>${n.gift[1]}</p>
      <div class="stat">Будущие силы<br>${n.path.map(a=>a[0]).join(" · ")}</div>
      <span class="link">Установить связь →</span></button>`).join("")}</div>${button("back","← Назад","","plain")}`;
}

function powerCard(j, list, state, pending) {
  const {p, bond, energy} = state;
  const {title, effect, upgrade, cost, needs, bond: threshold} = list[j];
  const known = !j || p.learned.includes(j);
  const missing = needs.filter(i=>!p.learned.includes(i));
  const locked = missing.length || energy < cost;
  return `<article class="card power ${known?"known":""}">
    <div class="line"><h3>${title}</h3><span class="price">${known ? "Открыто" : icon("gem")+" "+cost}</span></div>
    <p>${effect}</p>
    <div class="upgrade ${bond>=threshold?"active":""}">${icon("heart")} ${threshold}/5 · ${upgrade}</div>
    ${known ? "" : pending === j ? `<div class="actions">${button("cancel","Отмена","","plain")}${button("learn","Потратить "+cost,j,"primary",locked)}</div>`
    : button("buy",missing.length ? "Нужно открыть «"+missing.map(i=>list[i].title).join("» и «")+"»" : locked?"Не хватает энергии":"Изучить",j,"secondary",locked)}
  </article>`;
}
function tree(state, pending) {
  const {p} = state, list = powers(p);
  const card = j => powerCard(j, list, state, pending);
  return `<p>Каждую силу можно применить раз за долгий отдых. Привязанность усиливает её автоматически.</p>
    <div class="tree"><section>${card(0)}</section>
    <div class="branches">${[1,3].map((j,i)=>`<section><div class="kicker">${mark} ${i ? natures[p.nature].name : forms[p.form].name}</div>${card(j)}${card(j+1)}</section>`).join("")}</div>
    <section>${card(5)}</section></div>`;
}
export function profile(state, tab, pending) {
  const {p, gm, bond, energy} = state;
  const f = forms[p.form], n = natures[p.nature];
  const available = p.cared !== gm.rest;
  const scene = encounter(p,gm);
  return `<nav>${["Моя связь","Древо сил","Забота"].map((s,i)=>button("tab",icon(["egg","tree","heart"][i])+s,i,i===tab?"current":"")).join("")}</nav>
    <div class="meters">${[["gem","Энергия",energy,gm.energy],["heart","Привязанность",bond,5]].map(([symbol,label,value,max])=>`
      <div><div class="line"><span>${icon(symbol)} ${label}</span><b>${value} / ${max}</b></div><div class="track"><div style="width:${100*value/max}%"></div></div></div>`).join("")}</div>
    ${tab===1 ? tree(state,pending) : `<div class="split">
      <section class="card portrait"><div class="kicker">Новорождённый</div>
      <button class="zoom" data-cmd="zoom" aria-label="Рассмотреть облик">${art(p.look,p.tone)}</button>
      <h1>${childName(p)}</h1><p>${[f.name, p.name && looks[p.look], n.name].filter(Boolean).join(" · ")}</p>
      ${p.note?`<p class="note">${esc(p.note)}</p>`:""}
      ${button("edit","Изменить облик и характеристики","","plain")}
      </section>
      ${tab===0 ? `<section class="details"><div class="kicker">Первая сила · раз за долгий отдых</div>
        ${powerCard(0,powers(p),state)}
        <h2>${f.stats[p.stat]} ${p.score} · ${f.skill}</h2><p>${f.why}</p>
        <div class="calc">${calculate(p)}</div>
        <p class="small">Мать даёт энергию за задания. Тратьте её в древе сил. Забота на привалах укрепляет привязанность.</p>
        ${button("tab","Открыть древо сил →",1,"primary")}</section>`
      : `<section class="card ritual care"><div class="kicker">У костра</div><h2>${available?"Прислушайтесь":"Отклик"}</h2>
        <p class="story">${available ? scene.sign : scene.care[p.care][1]}</p>
        ${available ? scene.care.map(([label],j)=>button("care",label,j,"secondary")).join("") :
          p.roll ? `<p>На кубике ${p.roll.die} · Итог ${p.roll.total}<br><b>Привязанность +${p.roll.gain}</b></p>` : ""}
        <p class="small">${available ? bond===5?"Ваша связь достигла предела.":`Проверка связи · 1к20 ${bonus(p)[1]}. Любой выбор даёт +1 к привязанности, при результате 15 и выше вы получаете +2. Максимум 5.` : "Новая сцена откроется, когда мастер объявит следующий привал."}</p></section>`}
    </div><dialog><button data-cmd="close" aria-label="Закрыть">×</button>${art(p.look,p.tone)}<h2>${childName(p)}</h2></dialog>`}`;
}


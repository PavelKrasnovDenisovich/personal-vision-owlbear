import { actor, connect, demo, impersonate, save, slot } from "./store.js";
import { slots } from "./model.js";
import * as view from "./views.js";

const app = document.querySelector("#app");
let tab = 0, pending, selected = {}, current, managed, busy = false, draft, noticeTimer;
function notify(msg) {
  const box = document.querySelector("#notice");
  clearTimeout(noticeTimer);
  box.textContent = msg;
  noticeTimer = setTimeout(()=>box.textContent="", 4200);
}
function fail(error) {
  console.error(error);
  app.innerHTML = '<p>Не удалось загрузить связь. Проверьте доступ к комнате или хранилищу браузера.</p><button class="secondary" data-cmd="reload">Повторить</button>';
}
function resetUI() {
  pending = managed = draft = undefined;
  tab = 0;
  selected = {};
}
function render() {
  if (busy) return;
  const gm = actor.role === "GM";
  const i = gm ? managed : slots.find(j => slot(j).gm.owner === actor.id);
  const state = i === undefined ? null : slot(i);
  const p = state?.p;
  const identity = [actor.id,actor.role,i,p?.id,p?.step].join("/");
  if (identity !== current) {
    pending = draft = undefined;
    tab = 0;
    current = identity;
    window.scrollTo(0,0);
  }
  let body;
  if (gm) body = state ? view.manage(i,pending) : view.master(selected);
  else if (!state) body = view.waiting();
  else if (!p.step) body = view.egg(i);
  else if (p.step===1) body = view.chooseForm();
  else if (p.step===2 || (p.step===4 && pending==="edit")) body = view.appearance({...p,...draft});
  else if (p.step===3) body = view.nature(p);
  else body = view.profile(state,tab,pending);
  app.innerHTML = view.header()+"<main>"+body+"</main>";
  if (document.querySelector("#hold")) initHold(i);
}
async function commit(i, action, data) {
  if (busy) return;
  busy = app.inert = true;
  try {
    await save(i,action,data);
    pending = undefined;
    draft = undefined;
    if (action==="assign") {
      selected={};
      notify(demo ? "Яйцо назначено. Нажмите «Открыть за игрока»." : "Яйцо назначено.");
    } else if (action==="learn") notify("Сила открыта");
    else if (action==="care") notify("Божество откликнулось");
  } catch (e) {
    console.error(e);
    notify(e.message || "Не удалось сохранить выбор. Повторите попытку.");
  } finally {
    busy = app.inert = false;
    render();
  }
}
function initHold(i) {
  const hold = document.querySelector("#hold"), progress = document.querySelector("#progress");
  const hint = document.querySelector("#hint"), original = hint.textContent;
  let start, frame, source, done = false;
  function paint(value) {
    progress.value = value * 100;
    hold.style.setProperty("--glow",value);
    hold.querySelectorAll("path").forEach((line,j)=>line.style.strokeDashoffset=1-Math.min(1,Math.max(0,(value-.1-j*.25)*3)));
    hint.textContent = value===0 ? original : value<.4?"Под ладонью теплеет…":value<.8?"Скорлупа трескается…":"Ещё один удар сердца…";
  }
  function tick(now) {
    if (!hold.isConnected) return;
    const value = Math.min(1,Math.max(0,(now-start)/3000));
    paint(value);
    if (value<1) frame = requestAnimationFrame(tick);
    else {
      done=true;
      hold.classList.add("open");
      hint.textContent="Вы чувствуете ответ";
      setTimeout(()=>{if(hold.isConnected) commit(i,"hatch")},680);
    }
  }
  function begin(id) {
    if (done || source!==undefined) return;
    source=id;
    hold.classList.add("touch");
    start=performance.now();
    frame=requestAnimationFrame(tick);
  }
  function cancel(id) {
    if (done || source!==id) return;
    source=undefined;
    cancelAnimationFrame(frame);
    hold.classList.remove("touch");
    paint(0);
  }
  hold.onpointerdown = e=>{
    if(e.button || !e.isPrimary) return;
    hold.setPointerCapture(e.pointerId);
    begin(e.pointerId);
  };
  hold.onpointerup = hold.onpointercancel = hold.onlostpointercapture = e=>cancel(e.pointerId);
  hold.oncontextmenu = e=>e.preventDefault();
  hold.onkeydown = e=>{
    if ([" ","Enter"].includes(e.key)) { e.preventDefault(); if (!e.repeat) begin(e.key); }
  };
  hold.onkeyup = e=>cancel(e.key);
  hold.onblur = ()=>cancel(source);
}

const mySlot = () => slots.find(j=>slot(j).gm.owner===actor.id);
function formValues(form) {
  const data = Object.fromEntries(new FormData(form));
  for (const k of ["stat","look","tone","score","prof"]) data[k]=Number(data[k]);
  return data;
}
app.addEventListener("input",e=>{
  if (e.target.form?.id !== "appearance") return;
  draft = formValues(e.target.form);
  document.querySelector("#preview").innerHTML=view.art(draft.look,draft.tone);
  document.querySelector("#calculation").innerHTML=view.calculate(draft);
});
app.addEventListener("submit",e=>{
  e.preventDefault();
  if (e.target.id==="appearance") commit(mySlot(),pending==="edit"?"edit":"appearance",formValues(e.target));
});
function play(id) {
  if (!demo) return;
  document.querySelector("#notice").textContent="";
  resetUI();
  impersonate(id);
  render();
}
app.addEventListener("change",e=>{
  const el=e.target;
  if(el.id==="demo") play(el.value);
  if(el.classList.contains("choice")) {
    const card=el.closest("article");
    selected[card.dataset.slot]=el.value;
    card.querySelector("button").disabled=!el.value;
  }
});
app.addEventListener("click",e=>{
  const button = e.target.closest("[data-cmd]");
  if (!button || busy) return;
  const {cmd, value}=button.dataset, j=Number(value);
  switch(cmd) {
    case "reload": location.reload(); return;
    case "home": resetUI(); break;
    case "play": play(value); return;
    case "manage": managed=j; break;
    case "assign": commit(j,cmd,{owner:selected[j]}); return;
    case "confirm": pending=value; break;
    case "edit": pending="edit"; break;
    case "cancel": pending=draft=undefined; break;
    case "buy": pending=j; break;
    case "tab": tab=j; pending=undefined; window.scrollTo(0,0); break;
    case "zoom": document.querySelector("dialog").showModal(); return;
    case "close": document.querySelector("dialog").close(); return;
    case "rest": case "energy": case "love": case "reset": case "release": commit(j,cmd); return;
    case "learn": commit(mySlot(),cmd,{power:j}); return;
    case "form": case "nature": case "care": case "back": commit(mySlot(),cmd,{[cmd]:j}); return;
    default: return;
  }
  render();
  if (cmd==="buy") document.querySelector('[data-cmd="learn"]')?.focus({preventScroll:true});
});
connect(render,fail);

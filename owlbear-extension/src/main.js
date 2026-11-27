import OBR from "@owlbear-rodeo/sdk";
import { syncStatusLabel } from "./status-label.js";
import "./style.css";

let STATE_KEY = "party-book-v1";
let BINDINGS_KEY = "party-book-owlbear-bindings-v1";
let EXCLUDED_KEY = "party-book-owlbear-combat-excluded-v1";
let INITIATIVE_KEY = "party-book-owlbear-initiative-v1";
let TOKEN_HP_KEY = "party-book-owlbear-token-hp-v1";
const root = document.querySelector("#app");
let mode = "damage";
const selectedSteps = {};
let tokens = [];
let state = null;
let bindings = {};
let excluded = [];
let initiatives = {};
let tokenHp = {};
let role = "PLAYER";
let accountId = "";

const safeParse = (value, fallback) => { try { return JSON.parse(value) ?? fallback; } catch { return fallback; } };
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const normalized = (value) => String(value || "").trim().toLocaleLowerCase("ru");

function render(message = "") {
  if (role !== "GM") {
    root.innerHTML = `<main class="dashboard"><header class="tracker-head"><span class="book-mark">📖</span><div><div class="eyebrow">КНИГА ПАРТИИ</div><h1>Боевая панель</h1></div></header><p class="muted">Эта панель доступна только ведущему.</p></main>`;
    return;
  }
  const characters = state?.characters || [];
  const characterForToken = (token) => characters.find((character) => character.id === bindings[token.id])
    || characters.find((character) => normalized(character.name) === normalized(token.name));
  const visibleTokens = tokens.filter((token) => !excluded.includes(token.id)).sort((a, b) => {
    const ai = Number.isFinite(Number(initiatives[a.id])) ? Number(initiatives[a.id]) : null;
    const bi = Number.isFinite(Number(initiatives[b.id])) ? Number(initiatives[b.id]) : null;
    if (ai === null && bi !== null) return 1;
    if (bi === null && ai !== null) return -1;
    if (ai !== null && bi !== null && ai !== bi) return bi - ai;
    const aHasSheet = Boolean(characterForToken(a));
    const bHasSheet = Boolean(characterForToken(b));
    if (aHasSheet !== bHasSheet) return aHasSheet ? -1 : 1;
    return normalized(a.name).localeCompare(normalized(b.name), "ru");
  });
  const cards = visibleTokens.map((token, index) => {
    const character = characterForToken(token);
    const hp = character?.stats?.hp || tokenHp[token.id] || { current: 0, max: 0, temp: 0 };
    const current = Math.max(0, Number(hp?.current) || 0);
    const max = Math.max(0, Number(hp?.max) || 0);
    const pct = max ? Math.min(100, current / max * 100) : 0;
    const temp = Math.max(0, Number(hp?.temp) || 0);
    const armorClass = character?.stats?.ac ?? tokenHp[token.id]?.ac ?? "";
    const tokenStep = selectedSteps[token.id] ?? 1;
    const dead = character
      ? (character.statusEffects || []).some((s) => s.id === "dead")
      : Boolean(tokenHp[token.id]?.dead);
    const initiative = Number.isFinite(Number(initiatives[token.id])) ? Number(initiatives[token.id]) : "";
    const imageUrl = token.type === "IMAGE" && token.image?.url ? token.image.url : "";
    const avatar = imageUrl
      ? `<img src="${esc(imageUrl)}" alt="${esc(token.name || "Токен")}">`
      : `<span>${dead ? "💀" : "🎲"}</span>`;
    const acBadge = character
      ? `<span class="ac-shield" title="Класс доспеха ${esc(armorClass || "не задан")}" aria-label="КД ${esc(armorClass || "не задан")}"><svg viewBox="0 0 36 40" aria-hidden="true"><path d="M18 2 33 8v10c0 9.5-5.8 15.8-15 20C8.8 33.8 3 27.5 3 18V8z"/></svg><b>${esc(armorClass || "—")}</b></span>`
      : `<label class="ac-shield ac-shield-edit" title="Нажми, чтобы изменить КД"><svg viewBox="0 0 36 40" aria-hidden="true"><path d="M18 2 33 8v10c0 9.5-5.8 15.8-15 20C8.8 33.8 3 27.5 3 18V8z"/></svg><input type="number" min="0" max="99" value="${esc(armorClass)}" placeholder="КД" data-token-ac="${esc(token.id)}" aria-label="Класс доспеха для ${esc(token.name)}"></label>`;
    return `<article class="token-card ${dead ? "is-dead" : ""}">
      <div class="token-top"><div class="initiative-order">${index + 1}</div><div class="token-avatar">${avatar}${dead ? `<span class="death-mark" title="Мёртв">💀</span>` : ""}</div><div class="token-title"><strong>${esc(token.name || "Без имени")}</strong><small>${character ? esc(character.name) : "Без листа персонажа"}${dead ? " · МЁРТВ" : ""}</small></div><div class="token-tools">${acBadge}${character ? `<button class="quick-actions-trigger" type="button" data-quick-actions="${esc(token.id)}" title="Быстрые действия персонажа" aria-label="Открыть действия ${esc(character.name)}">⚔</button>` : ""}<label class="initiative-control" title="Инициатива"><span class="initiative-entry"><button class="roll-initiative" type="button" data-roll-initiative="${esc(token.id)}" title="Бросить инициативу" aria-label="Бросить инициативу для ${esc(token.name)}">🎲</button><input type="number" step="1" data-initiative="${esc(token.id)}" value="${initiative}" placeholder="ИНИЦ." aria-label="Текущая инициатива для ${esc(token.name)}"></span></label></div><div class="hp-number">${current}<small> / ${max}</small></div></div>
      ${character ? `<div class="hp-meter"><span style="width:${pct}%"></span></div>${temp ? `<div class="temp-hp">Временные HP: ${temp}</div>` : `<div class="temp-hp">&nbsp;</div>`}` : `<div class="standalone-hp"><label>ТЕКУЩИЕ HP<input type="number" min="0" step="1" value="${current}" data-token-hp="current" data-token-id="${esc(token.id)}"></label><label>МАКС. HP<input type="number" min="0" step="1" value="${max}" data-token-hp="max" data-token-id="${esc(token.id)}"></label></div><div class="hp-meter"><span style="width:${pct}%"></span></div>`}
      <div class="change-controls"><div class="mode-toggle"><button class="mode-button ${mode === "damage" ? "selected damage" : ""}" data-mode="damage" aria-label="Урон">−</button><button class="mode-button ${mode === "heal" ? "selected heal" : ""}" data-mode="heal" aria-label="Лечение">＋</button></div><div class="slider-wrap ${mode}"><div class="slider-caption"><span>${mode === "damage" ? "Урон" : "Лечение"}</span><b>${mode === "damage" ? "−" : "+"}${tokenStep} HP</b></div><input type="range" min="1" max="50" step="1" value="${tokenStep}" style="--range-fill:${((tokenStep - 1) / 49) * 100}%" data-step="${esc(token.id)}" aria-label="Размер изменения HP от 1 до 50"></div><button class="apply-change ${mode}" data-apply="${esc(token.id)}">${mode === "damage" ? "Нанести" : "Вылечить"}</button></div>
      <button class="exclude-token" data-exclude-token="${esc(token.id)}">Убрать из боя</button>
    </article>`;
  }).join("");
  root.innerHTML = `<main class="dashboard"><header class="tracker-head"><span class="book-mark">📖</span><div><div class="eyebrow">КНИГА ПАРТИИ</div><h1>Боевая панель</h1></div><button class="refresh" id="refresh" title="Обновить">↻</button></header>
    <div class="summary"><span>${visibleTokens.length} токенов в бою · порядок инициативы ↓</span><span class="global-mode ${mode}">${mode === "damage" ? "⚔ Урон" : "✚ Лечение"}</span></div>
    <p class="initiative-hint">Впиши результат инициативы в карточку — список перестроится автоматически.</p>
    ${excluded.length ? `<button class="restore-excluded" id="restore-excluded">Вернуть исключённые токены (${excluded.length})</button>` : ""}
    ${message ? `<p class="toast">${esc(message)}</p>` : ""}
    <section class="token-list">${cards || `<div class="empty">Нет токенов в боевом списке. Можно вернуть ранее исключённые.</div>`}</section>
    <footer>Изменения HP сохраняются в листах ведущего и не раскрываются игрокам.</footer></main>`;
  root.querySelectorAll("[data-mode]").forEach((button) => button.addEventListener("click", () => { mode = button.dataset.mode; render(); }));
  root.querySelectorAll(".token-avatar img").forEach((img) => img.addEventListener("error", () => img.replaceWith(document.createTextNode("🎲")), { once: true }));
  root.querySelectorAll("[data-step]").forEach((input) => input.addEventListener("input", () => {
    selectedSteps[input.dataset.step] = Number(input.value);
    input.style.setProperty("--range-fill", `${((Number(input.value) - 1) / 49) * 100}%`);
    const label = input.closest(".slider-wrap")?.querySelector(".slider-caption b");
    if (label) label.textContent = `${mode === "damage" ? "−" : "+"}${selectedSteps[input.dataset.step]} HP`;
  }));
  root.querySelector("#refresh")?.addEventListener("click", refresh);
  root.querySelectorAll("[data-quick-actions]").forEach((button) => button.addEventListener("click", () => openQuickActions(button.dataset.quickActions)));
  root.querySelectorAll("[data-apply]").forEach((button) => button.addEventListener("click", () => applyChange(button.dataset.apply)));
  root.querySelectorAll("[data-token-hp]").forEach((input) => input.addEventListener("change", () => {
    const tokenId = input.dataset.tokenId;
    const record = tokenHp[tokenId] ||= { current: 0, max: 0, temp: 0, dead: false };
    const previous = Number(record.current) || 0;
    record[input.dataset.tokenHp] = Math.max(0, Number(input.value) || 0);
    if (input.dataset.tokenHp === "max" && record.max > 0) record.current = Math.min(record.current, record.max);
    if (record.max > 0) record.current = Math.min(record.current, record.max);
    if (previous > 0 && record.current <= 0) record.dead = true;
    if (record.current > 0) record.dead = false;
    localStorage.setItem(TOKEN_HP_KEY, JSON.stringify(tokenHp));
    render(`${tokens.find((token) => token.id === tokenId)?.name || "Токен"}: HP обновлены.`);
  }));
  root.querySelectorAll("[data-token-ac]").forEach((input) => input.addEventListener("change", () => {
    const tokenId = input.dataset.tokenAc;
    const record = tokenHp[tokenId] ||= { current: 0, max: 0, temp: 0, dead: false };
    record.ac = input.value.trim() === "" ? null : Math.max(0, Math.min(99, Number(input.value) || 0));
    localStorage.setItem(TOKEN_HP_KEY, JSON.stringify(tokenHp));
    render(`${tokens.find((token) => token.id === tokenId)?.name || "Токен"}: КД ${record.ac ?? "не задан"}.`);
  }));
  root.querySelectorAll("[data-exclude-token]").forEach((button) => button.addEventListener("click", () => {
    excluded = [...new Set([...excluded, button.dataset.excludeToken])];
    localStorage.setItem(EXCLUDED_KEY, JSON.stringify(excluded));
    render("Токен убран из боевого списка.");
  }));
  root.querySelectorAll("[data-initiative]").forEach((input) => input.addEventListener("change", () => {
    const tokenId = input.dataset.initiative;
    if (input.value.trim() === "") delete initiatives[tokenId];
    else initiatives[tokenId] = Number(input.value);
    localStorage.setItem(INITIATIVE_KEY, JSON.stringify(initiatives));
    const name = tokens.find((token) => token.id === tokenId)?.name || "Токен";
    render(input.value.trim() === "" ? `${name}: инициатива очищена.` : `${name}: инициатива ${input.value}.`);
  }));
  root.querySelectorAll("[data-roll-initiative]").forEach((button) => button.addEventListener("click", () => {
    const tokenId = button.dataset.rollInitiative;
    const token = tokens.find((entry) => entry.id === tokenId);
    const character = characters.find((entry) => entry.id === bindings[tokenId])
      || characters.find((entry) => normalized(entry.name) === normalized(token?.name));
    const dexterity = Number(character?.stats?.abilityScores?.dex?.score);
    const modifier = character && Number.isFinite(dexterity) ? Math.floor((dexterity - 10) / 2) : 0;
    const natural = 1 + Math.floor(Math.random() * 20);
    const total = natural + modifier;
    initiatives[tokenId] = total;
    localStorage.setItem(INITIATIVE_KEY, JSON.stringify(initiatives));
    render(`${token?.name || "Токен"}: инициатива ${total}.`);
    showInitiativeResult(token?.name || "Токен", natural, modifier, total);
  }));
  root.querySelector("#restore-excluded")?.addEventListener("click", () => {
    excluded = [];
    localStorage.setItem(EXCLUDED_KEY, "[]");
    render("Исключённые токены возвращены.");
  });
}

function applyChange(tokenId) {
  const token = tokens.find((item) => item.id === tokenId);
  const character = state?.characters?.find((c) => c.id === bindings[tokenId])
    || state?.characters?.find((c) => normalized(c.name) === normalized(token?.name));
  const record = character?.stats?.hp || (tokenHp[tokenId] ||= { current: 0, max: 0, temp: 0, dead: false });
  const hp = record;
  const previousCurrent = Number(hp.current) || 0;
  const amount = Math.max(1, Math.min(50, Number(selectedSteps[tokenId]) || 1));
  if (mode === "damage") {
    const absorbed = Math.min(Math.max(0, Number(hp.temp) || 0), amount);
    hp.temp = Math.max(0, (Number(hp.temp) || 0) - absorbed);
    hp.current = Math.max(0, (Number(hp.current) || 0) - (amount - absorbed));
  } else {
    hp.current = Math.min(Math.max(0, Number(hp.max) || 0), (Number(hp.current) || 0) + amount);
  }
  if (previousCurrent > 0 && Number(hp.current) <= 0 && character) {
    character.statusEffects ||= [];
    if (!character.statusEffects.some((status) => status.id === "dead")) character.statusEffects.push({ id: "dead", icon: "💀", name: "Мёртв", duration: "HP достигли 0" });
    const linkedTokens = tokens.filter((entry) => bindings[entry.id] === character.id || normalized(entry.name) === normalized(character.name));
    linkedTokens.forEach((token) => syncStatusLabel(token.id, character));
  }
  if (!character) {
    hp.dead = previousCurrent > 0 && Number(hp.current) <= 0 ? true : Number(hp.current) > 0 ? false : Boolean(hp.dead);
    localStorage.setItem(TOKEN_HP_KEY, JSON.stringify(tokenHp));
  }
  if (character) localStorage.setItem(STATE_KEY, JSON.stringify(state));
  render(`${token?.name || character?.name || "Токен"}: ${mode === "damage" ? "−" : "+"}${amount} HP`);
}

function openQuickActions(tokenId) {
  const token = tokens.find((entry) => entry.id === tokenId);
  const character = findCharacter(tokenId);
  if (!character) return;
  const overlay = document.createElement("div");
  overlay.className = "quick-action-overlay";
  overlay.innerHTML = `<section class="quick-action-panel" role="dialog" aria-modal="true"><header><div><small>БОЕВОЙ ЛИСТ · ${esc(character.name)}</small><h2>Быстрые действия</h2></div><button class="quick-close" aria-label="Закрыть">×</button></header><div class="quick-action-content"></div></section>`;
  document.body.append(overlay);
  const content = overlay.querySelector(".quick-action-content");
  const close = () => overlay.remove();
  overlay.querySelector(".quick-close").addEventListener("click", close);
  overlay.addEventListener("click", (event) => { if (event.target === overlay) close(); });
  const currentCharacter = () => findCharacter(tokenId);
  const saveState = () => { localStorage.setItem(STATE_KEY, JSON.stringify(state)); render(); };
  const categoryFor = (entry, type) => {
    if (entry.bonusAction === true || entry.isBonusAction === true) return "bonus";
    const side = String(entry.actionSide ?? entry.action_side ?? entry.hand ?? entry.side ?? "").toLocaleLowerCase("ru");
    if (/^(right|bonus|бонус|правая|правый|правую)$/.test(side)) return "bonus";
    if (/^(left|action|действие|левая|левый|левую)$/.test(side)) return "action";
    const text = [entry.category, entry.activation, entry.actionType, entry.action_type, entry.actionCategory, entry.action_category, entry.actionSide, entry.action_side, entry.hand, entry.side, entry.cost, entry.type, entry.activationType, entry.activation_type, entry.actionCost, entry.action_cost, entry.actionEconomy, entry.action_economy, entry.trigger, entry.summary, entry.description, entry.note, entry.bonusAction, entry.isBonusAction]
      .filter((value) => value !== null && value !== undefined).join(" ").toLocaleLowerCase("ru");
    if (/реакц|reaction|свободн|free.?action/.test(text)) return null;
    if (/бонус|дополнительн|bonus|right.?hand|прав\w*\s*рук|bonus.?action/.test(text)) return "bonus";
    if (/действие|атака|action|основн|left.?hand|лев\w*\s*рук/.test(text)) return "action";
    return type === "ability" ? "action" : (type === "spell" ? "action" : null);
  };
  const entriesFor = (kind) => {
    const ch = currentCharacter();
    const separateBonusActions = [ch.bonusActions, ch.bonus_actions, ch.bonusAbilities, ch.bonus_abilities, ch.bonusActionAbilities, ch.bonus_action_abilities, ch.rightHand, ch.right_hand, ch.rightHandActions, ch.right_hand_actions]
      .filter(Array.isArray).flat().map((item) => ({ ...item, bonusAction: true, category: item.category || "Бонусное действие" }));
    const separateMainActions = [ch.actions, ch.mainActions, ch.main_actions, ch.actionAbilities, ch.action_abilities, ch.leftHand, ch.left_hand, ch.leftHandActions, ch.left_hand_actions]
      .filter(Array.isArray).flat().map((item) => ({ ...item, category: item.category || "Действие" }));
    const abilities = [...(ch.abilities || []), ...separateMainActions, ...separateBonusActions];
    const uniqueAbilities = abilities.filter((a, index) => !a.passive && (!a.id || abilities.findIndex((x) => x.id && x.id === a.id) === index));
    const typedAbilities = uniqueAbilities.filter((a) => categoryFor(a, "ability") === kind);
    const useFallback = kind === "bonus" && typedAbilities.length === 0 && uniqueAbilities.length > 0;
    const visibleAbilities = useFallback ? uniqueAbilities : typedAbilities;
    return [
      ...visibleAbilities.map((item) => ({ ...item, entryType: "ability", quickFallback: useFallback })),
      ...(ch.spells || []).filter((s) => categoryFor(s, "spell") === kind).map((item) => ({ ...item, entryType: "spell" }))
    ];
  };
  const showCategories = () => {
    content.innerHTML = `<p class="quick-intro">Выбери тип хода для ${esc(character.name)}.</p><div class="quick-category-grid"><button data-kind="action"><span>⚔</span><strong>Действие</strong><small>Атаки и способности</small></button><button data-kind="bonus"><span>✦</span><strong>Бонусное действие</strong><small>Бонусные способности</small></button></div>`;
    content.querySelectorAll("[data-kind]").forEach((button) => button.addEventListener("click", () => showEntries(button.dataset.kind)));
  };
  const showEntries = (kind) => {
    const title = kind === "bonus" ? "Бонусное действие" : "Действие";
    const entries = entriesFor(kind);
    const fallbackNote = entries.some((entry) => entry.quickFallback) ? `<p class="quick-fallback-note">В листе не распознана категория бонусного действия; показаны активные способности, чтобы их можно было вызвать отсюда.</p>` : "";
    content.innerHTML = `<button class="quick-back">← К выбору типа</button><h3>${title}</h3>${fallbackNote}${entries.length ? `<div class="quick-entry-list">${entries.map((entry, index) => `<button class="quick-entry" data-entry-index="${index}"><strong>${esc(entry.name)}</strong><span>${esc(entry.entryType === "spell" ? `${entry.tier || "Заговор"}${entry.category ? ` · ${entry.category}` : ""}` : `${entry.quickFallback ? "Активная способность · тип не указан" : entry.category || entry.tier || "Способность"}${entry.rollFormula ? ` · ${entry.rollFormula}` : ""}`)}</span></button>`).join("")}</div>` : `<p class="quick-empty">В этой категории пока нет активных способностей.</p>`}`;
    content.querySelector(".quick-back").addEventListener("click", showCategories);
    content.querySelectorAll("[data-entry-index]").forEach((button) => button.addEventListener("click", () => useEntry(entries[Number(button.dataset.entryIndex)])));
  };
  const result = (title, description, diceHTML, extra = "") => {
    content.innerHTML = `<button class="quick-back">← К действиям</button><div class="quick-result"><small>РЕЗУЛЬТАТ · ${esc(token?.name || character.name)}</small><h2>${esc(title)}</h2>${description ? `<p>${esc(description)}</p>` : ""}${diceHTML}${extra}<button class="quick-done">Готово</button></div>`;
    content.querySelector(".quick-back").addEventListener("click", () => showEntries(quickKind));
    content.querySelector(".quick-done").addEventListener("click", close);
  };
  let quickKind = "action";
  const roll = (formula) => {
    const normalizedFormula = String(formula || "").replace(/[кК]/g, "d").replace(/\s/g, "");
    const terms = normalizedFormula.match(/[+-]?\d*d\d+|[+-]?\d+/gi);
    if (!terms || terms.join("") !== normalizedFormula) throw new Error("Формула броска некорректна: " + formula);
    let total = 0, natural = null;
    const rolls = [];
    for (const term of terms) {
      const match = term.match(/^([+-]?)(\d*)d(\d+)$/i);
      if (!match) { total += Number(term); rolls.push(term); continue; }
      const sign = match[1] === "-" ? -1 : 1, count = Number(match[2] || 1), sides = Number(match[3]);
      if (count > 100 || sides > 1000) throw new Error("Слишком много костей в формуле.");
      const results = Array.from({ length: count }, () => 1 + Math.floor(Math.random() * sides));
      if (sides === 20 && count === 1) natural = results[0];
      total += sign * results.reduce((sum, value) => sum + value, 0);
      rolls.push(`${sign < 0 ? "−" : ""}[${results.join(", ")}]`);
    }
    return { total, natural, rolls: rolls.join(" ") };
  };
  const doubleDice = (formula) => String(formula || "").replace(/[кК]/g, "d").replace(/([+-]?)(\d*)d(\d+)/gi, (_, sign, count, sides) => `${sign}${(Number(count) || 1) * 2}d${sides}`);
  const dieCard = (label, value, formula, rolls, klass = "") => `<div class="quick-die-card"><div class="quick-die ${klass}">${value}</div><label>${label}</label><small>${esc(formula)} · ${esc(rolls)}</small></div>`;
  const showSaveResult = (entry, formula, rolled) => {
    const dc = entry.saveDC ?? currentCharacter()?.stats?.spellDC ?? "—";
    const amount = rolled.total;
    content.innerHTML = `<button class="quick-back">← К действиям</button><div class="quick-result"><small>РЕЗУЛЬТАТ · ${esc(token?.name || character.name)}</small><h2>${esc(entry.name)} · спасбросок ${esc(entry.saveAbility)}</h2><p>${esc(entry.summary || entry.note || "Цель совершает спасбросок.")}</p>${dieCard("Урон при провале", amount, formula, rolled.rolls)}<div class="quick-save-dc">Сл спасброска: <strong>${esc(dc)}</strong></div><div class="quick-save-buttons"><button data-save="half">Цель преуспела · половина</button><button data-save="full">Цель провалила · полный урон</button></div><button class="quick-done">Закрыть</button></div>`;
    content.querySelector(".quick-back").addEventListener("click", () => showEntries(quickKind));
    content.querySelector('[data-save="half"]').onclick = () => showOutcome(entry, formula, Math.floor(amount / 2), "Успешный спасбросок · половина урона");
    content.querySelector('[data-save="full"]').onclick = () => showOutcome(entry, formula, amount, "Провал спасброска · полный урон");
    content.querySelector(".quick-done").onclick = close;
  };
  const showOutcome = (entry, formula, amount, label) => result(`${entry.name} · ${label}`, entry.summary || entry.note || "", dieCard("Итоговый урон", amount, formula, ""));
  const resolveEffect = (entry, formula, effect, attackFormula = "", extraFormula = "") => {
    try {
      if (entry.saveAbility && formula) { showSaveResult(entry, formula, roll(formula)); return; }
      let attack = attackFormula ? roll(attackFormula) : null;
      const critical = effect === "damage" && attack?.natural === 20;
      const actualFormula = critical ? doubleDice(formula) : formula;
      const actualExtra = critical ? doubleDice(extraFormula) : extraFormula;
      const effectRoll = actualFormula ? roll(actualFormula) : null;
      const extraRoll = actualExtra ? roll(actualExtra) : null;
      const totalEffect = (effectRoll?.total || 0) + (extraRoll?.total || 0);
      if (effect === "heal" && (entry.entryType !== "spell" || entry.quickHealSelf)) {
        const ch = currentCharacter();
        if (ch?.stats?.hp) { ch.stats.hp.current = Math.min(Number(ch.stats.hp.max) || 0, (Number(ch.stats.hp.current) || 0) + (effectRoll?.total ?? attack?.total ?? 0)); saveState(); }
      }
      const attackPart = attack ? dieCard(`Бросок атаки${attack.natural === 20 ? " · КРИТИЧЕСКИЙ УСПЕХ" : attack.natural === 1 ? " · ЕСТЕСТВЕННАЯ ЕДИНИЦА" : ""}`, attack.total, attackFormula, attack.rolls, attack.natural === 20 ? "critical" : attack.natural === 1 ? "fumble" : "") : "";
      const effectPart = effectRoll || extraRoll ? dieCard(`${effect === "heal" ? "Лечение" : effect === "damage" ? "Урон" : "Результат эффекта"}${critical ? " · КРИТИЧЕСКИЙ УРОН" : ""}`, totalEffect, [actualFormula, actualExtra].filter(Boolean).join(" + "), [effectRoll?.rolls, extraRoll?.rolls].filter(Boolean).join(" + "), critical ? "critical" : "") : "";
      result(entry.name, entry.summary || entry.note || "", `${attackPart}${effectPart}` || `<div class="quick-no-roll">Эффект способности показан выше; бросок для неё не задан.</div>`);
    } catch (error) { alert(error.message); }
  };
  const useAbility = (entry) => {
    const ch = currentCharacter();
    const ability = ch?.abilities?.find((item) => item.id === entry.id);
    if (!ability) return;
    if (Number(ability.usesMax) > 0 && Number(ability.usesLeft) <= 0) { alert("Использования способности закончились."); return; }
    if (Number(ability.usesMax) > 0) ability.usesLeft--;
    saveState();
    const healingRoll = ability.rollEffect === "heal" && !ability.effectFormula;
    resolveEffect({ ...ability, entryType: "ability" }, healingRoll ? ability.rollFormula || "" : ability.effectFormula || "", ability.rollEffect || "none", healingRoll ? "" : ability.rollFormula || "", ability.extraDamageFormula || "");
  };
  const spellFormula = (spell, level) => {
    const base = String(spell.effectFormula || "").trim();
    const increment = String(spell.upcastEffectFormula || "").trim();
    const baseLevel = Number((String(spell.tier || "").match(/\d+/) || [])[0]) || 0;
    return base + Array.from({ length: Math.max(0, Number(level || baseLevel) - baseLevel) }, () => increment).filter(Boolean).map((part) => `+${part}`).join("");
  };
  const castAt = (spell, level, healSelf = true) => {
    const ch = currentCharacter();
    if (!ch) return;
    if (level) {
      const slot = ch.spellSlots?.[level];
      if (!slot || Number(slot.remaining) < 1) { alert("В ячейках этого уровня нет использований."); return; }
      slot.remaining--;
    }
    saveState();
    const formula = spellFormula(spell, level);
    resolveEffect({ ...spell, entryType: "spell", quickHealSelf: healSelf }, formula, spell.rollEffect || "none", spell.rollFormula || "", "");
  };
  const chooseSlot = (spell, healSelf = true) => {
    const baseLevel = Number((String(spell.tier || "").match(/\d+/) || [])[0]) || 0;
    content.innerHTML = `<button class="quick-back">← К действиям</button><h3>Выбери ячейку · ${esc(spell.name)}</h3><div class="quick-slot-grid">${Array.from({ length: 9 }, (_, index) => {
      const level = index + 1, slot = currentCharacter()?.spellSlots?.[level] || { max: 0, remaining: 0 };
      const disabled = level < baseLevel || Number(slot.remaining) < 1;
      return `<button data-slot="${level}" ${disabled ? "disabled" : ""}><strong>${level}</strong><span>${Number(slot.remaining) || 0} / ${Number(slot.max) || 0} осталось</span></button>`;
    }).join("")}</div>`;
    content.querySelector(".quick-back").onclick = () => showEntries(quickKind);
    content.querySelectorAll("[data-slot]:not(:disabled)").forEach((button) => button.onclick = () => castAt(spell, Number(button.dataset.slot), healSelf));
  };
  const useSpell = (entry) => {
    const spell = currentCharacter()?.spells?.find((item) => item.id === entry.id);
    if (!spell) return;
    if (spell.rollEffect === "heal") {
      content.innerHTML = `<button class="quick-back">← К действиям</button><h3>${esc(spell.name)}</h3><p class="quick-intro">Кого лечит заклинание?</p><div class="quick-category-grid"><button data-heal="self"><span>✚</span><strong>Себя</strong><small>HP персонажа обновятся</small></button><button data-heal="other"><span>✧</span><strong>Другое существо</strong><small>Показать бросок лечения</small></button></div>`;
      content.querySelector(".quick-back").onclick = () => showEntries(quickKind);
      content.querySelector('[data-heal="self"]').onclick = () => continueSpell(true);
      content.querySelector('[data-heal="other"]').onclick = () => continueSpell(false);
    } else continueSpell(true);
    function continueSpell(healSelf) {
      const level = Number((String(spell.tier || "").match(/\d+/) || [])[0]) || 0;
      if (/заговор|cantrip/i.test(spell.tier || "") || !level) castAt(spell, null, healSelf);
      else chooseSlot(spell, healSelf);
    }
  };
  const useEntry = (entry) => {
    quickKind = categoryFor(entry, entry.entryType) || "action";
    if (entry.entryType === "spell") useSpell(entry); else useAbility(entry);
  };
  showCategories();
}

function findCharacter(tokenId) {
  const token = tokens.find((entry) => entry.id === tokenId);
  return state?.characters?.find((entry) => entry.id === bindings[tokenId])
    || state?.characters?.find((entry) => normalized(entry.name) === normalized(token?.name));
}

function showInitiativeResult(name, natural, modifier, total) {
  const overlay = document.createElement("div");
  const isCritical = natural === 20;
  const isFumble = natural === 1;
  const color = isCritical ? "#e5bd77" : isFumble ? "#d87867" : "#9ebc7a";
  overlay.style.cssText = "position:fixed;inset:0;z-index:99999;display:grid;place-items:center;padding:22px;background:#090c0cf5;color:#f1f2e9;text-align:center;font-family:system-ui,sans-serif";
  overlay.innerHTML = `<div style="max-width:340px"><div style="font-size:13px;color:#aab3a4">Инициатива · ${esc(name)}</div><div style="width:min(220px,58vw);aspect-ratio:1;margin:24px auto 14px;border:5px solid ${color};border-radius:50%;display:grid;place-items:center;background:radial-gradient(circle at 35% 28%,#3a4932,#1a2118 68%);box-shadow:0 0 0 11px ${color}22,0 0 65px ${color}55"><span style="font:clamp(72px,16vw,120px) Georgia,serif;color:${color}">${total}</span></div><div style="font-size:18px;font-weight:750;color:${color}">${isCritical ? "НАТУРАЛЬНАЯ 20 · КРИТИЧЕСКИЙ УСПЕХ" : isFumble ? "НАТУРАЛЬНАЯ 1" : "БРОСОК ИНИЦИАТИВЫ"}</div><div style="margin:12px 0 22px;font:14px ui-monospace,monospace;color:#d1d8ca">d20: ${natural}　${modifier >= 0 ? "+" : "−"} ЛОВ ${Math.abs(modifier)}　= ${total}</div><button type="button" style="border:0;border-radius:9px;padding:11px 22px;background:#c9e3a1;color:#1f2819;font-weight:800;cursor:pointer">Продолжить</button></div>`;
  document.body.append(overlay);
  overlay.querySelector("button").addEventListener("click", () => overlay.remove());
}

async function refresh() {
  state = safeParse(localStorage.getItem(STATE_KEY), { characters: [] });
  bindings = safeParse(localStorage.getItem(BINDINGS_KEY), {});
  excluded = safeParse(localStorage.getItem(EXCLUDED_KEY), []);
  initiatives = safeParse(localStorage.getItem(INITIATIVE_KEY), {});
  tokenHp = safeParse(localStorage.getItem(TOKEN_HP_KEY), {});
  try {
    tokens = await OBR.scene.items.getItems((item) => item.layer === "CHARACTER" && item.visible !== false);
  } catch { tokens = []; }
  let bindingsChanged = false;
  const characters = state?.characters || [];
  for (const token of tokens) {
    if (characters.some((character) => character.id === bindings[token.id])) continue;
    const match = characters.find((character) => normalized(character.name) === normalized(token.name));
    if (match) {
      bindings[token.id] = match.id;
      bindingsChanged = true;
    }
  }
  if (bindingsChanged) localStorage.setItem(BINDINGS_KEY, JSON.stringify(bindings));
  render();
}

OBR.onReady(async () => {
  accountId = await OBR.player.getId();
  const ownerId = encodeURIComponent(accountId);
  STATE_KEY = `party-book-v1:${ownerId}`;
  BINDINGS_KEY = `party-book-owlbear-bindings-v1:${ownerId}`;
  EXCLUDED_KEY = `party-book-owlbear-combat-excluded-v1:${ownerId}`;
  INITIATIVE_KEY = `party-book-owlbear-initiative-v1:${ownerId}`;
  TOKEN_HP_KEY = `party-book-owlbear-token-hp-v1:${ownerId}`;
  role = await OBR.player.getRole();
  if (role !== "GM") { render(); return; }
  await refresh();
  OBR.scene.items.onChange(refresh);
  window.addEventListener("storage", (event) => {
    if ([STATE_KEY, BINDINGS_KEY, EXCLUDED_KEY, INITIATIVE_KEY, TOKEN_HP_KEY].includes(event.key)) refresh();
  });
});

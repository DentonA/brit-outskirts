import { storeGame } from "./save.ts";
import { state, view, resetActors, save, say, tone } from "./session.ts";
import { $, el, button } from "./dom.ts";
import { startInteraction, drawHUD, paintMarks } from "./play.ts";
import { iconURL } from "./sprites.ts";
import { bonuses, goods, grams, type Item } from "./items.ts";
import {
  tooHeavy,
  carriedGrams,
  carryLimit,
  liftedGrams,
  bagCapacity,
  belongs,
  buy,
  craft,
  equip,
  itemName,
  odds,
  position,
  price,
  sell,
  transfer,
  wearing,
} from "./model.ts";
import { gameState, advanceDay, currentSpot } from "./expedition.ts";
import { takePick, reinforce } from "./mining.ts";
import { guardOwner, shaftPanel } from "./dungeon-ui.ts";
import {
  raiseGuard,
  combatPanel,
  miningTrail,
  forgePanel,
  veinPanel,
  lockedPanel,
  recoverAtGate,
} from "./mine-ui.ts";

const kg = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 });
const kilograms = (grams: number) => kg.format(grams / 1000);

function itemWeightLabel(item: Item) {
  return kilograms(liftedGrams(state, item)) + " кг";
}

let drag: { i: Item; ox: number; oy: number; ghost: HTMLImageElement | null; pid: number } | null = null;
let lastTap: { time: number; id: number } | null = null;
export function closePanel() {
  if (view.modal === "defeat") return;
  view.modal = "";
  view.selected = 0;
  drawUI();
}
function itemNode(i: Item) {
  const b = el("button", "item" + (i.id === view.selected ? " sel" : ""));
  b.type = "button";
  b.dataset.id = String(i.id);
  b.title = itemName(i) + " · " + itemWeightLabel(i);
  b.setAttribute("aria-label", itemName(i));
  b.style.left = i.x + "%";
  b.style.top = i.y + "%";
  b.style.zIndex = String(i.z);
  const img = new Image();
  img.src = iconURL(i.kind, i.q);
  img.draggable = false;
  b.append(img);
  b.onpointerdown = (e) => beginDrag(e, i);
  b.onclick = (e) => {
    if (e.detail === 0) choose(i);
  };
  return b;
}
function surface(owner: string, wood = false) {
  const area = el("div", "surface" + (wood ? " wood" : ""));
  area.dataset.owner = owner;
  const items = belongs(state, owner);
  if (!items.length) area.append(el("span", "empty", owner === "pack" ? "Рюкзак пуст" : "Пусто"));
  for (const i of items) area.append(itemNode(i));
  return area;
}
function inspectable(owner: string) {
  return owner === "pack" || owner === "equipped" || owner === view.modal;
}
function choose(i: Item) {
  view.selected = i.id;
  drawUI();
}
export function changed(message?: string) {
  save();
  drawUI();
  if (message) say(message);
}
function transferTo(i: Item, to: string, x?: number, y?: number) {
  const err = transfer(state, i, to, x, y);
  if (err) {
    say(err, false);
    return;
  }
  tone(220, 0.04, 150);
  view.selected = i.id;
  changed();
}
function beginDrag(e: PointerEvent, i: Item) {
  if (e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  drag = { i, ox: e.clientX, oy: e.clientY, ghost: null, pid: e.pointerId };
}
document.addEventListener("pointermove", (e) => {
  if (!drag || drag.pid !== e.pointerId) return;
  if (Math.hypot(e.clientX - drag.ox, e.clientY - drag.oy) > 4 && !drag.ghost) {
    drag.ghost = new Image();
    drag.ghost.className = "ghost";
    drag.ghost.src = iconURL(drag.i.kind, drag.i.q);
    document.body.append(drag.ghost);
  }
  if (drag.ghost) {
    drag.ghost.style.left = e.clientX + "px";
    drag.ghost.style.top = e.clientY + "px";
  }
});
document.addEventListener("pointercancel", () => {
  drag?.ghost?.remove();
  drag = null;
});
document.addEventListener("pointerup", (e) => {
  if (!drag || drag.pid !== e.pointerId) return;
  const { i, ghost } = drag;
  drag = null;
  if (ghost) {
    ghost.remove();
    const drop = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-owner]");
    if (!drop || !inspectable(i.owner)) return;
    const r = drop.getBoundingClientRect(),
      to = drop.dataset.owner!;
    transferTo(
      i,
      to,
      Math.min(92, Math.max(8, (100 * (e.clientX - r.left)) / r.width)),
      Math.min(89, Math.max(11, (100 * (e.clientY - r.top)) / r.height)),
    );
    return;
  }
  const now = performance.now(),
    dbl = lastTap?.id === i.id && now - lastTap.time < 380;
  lastTap = { id: i.id, time: now };
  if (dbl && i.owner !== "pack" && i.owner !== "equipped") {
    transferTo(i, "pack");
    return;
  }
  if (dbl && i.owner === "pack" && goods[i.kind][2]) {
    equip(state, i);
    changed("Надето · " + itemName(i));
    return;
  }
  choose(i);
});
function renderActions() {
  const div = $("#actions");
  div.replaceChildren();
  const i = state.items.find((i) => i.id === view.selected && inspectable(i.owner));
  if (!i) {
    div.append(
      el("div", "itemnote", view.tab === "pack" ? "Выбери вещь для осмотра." : "Выбери предмет экипировки."),
    );
    return;
  }
  div.append(el("b", "", itemName(i)));
  const info =
    (i.kind === "blade" ? "Урон · " + [9, 11, 14][i.q] : bonuses[i.kind]) ||
    (i.kind === "pouch" ? "Вместимость · " + bagCapacity(i) : "");
  div.append(el("div", "itemnote", [info, "Вес · " + itemWeightLabel(i), "Цена · " + price(i)].filter(Boolean).join("　")));
  const opts = el("div", "act");
  if (i.owner === "equipped")
    opts.append(
      button("Снять", () => {
        position(state, i, "pack");
        view.tab = "pack";
        changed();
      }),
    );
  if (i.owner === "pack" && goods[i.kind][2])
    opts.append(
      button("Надеть", () => {
        equip(state, i);
        changed("Надето · " + itemName(i));
      }),
    );
  if (i.kind === "pouch" && ["pack", "equipped"].includes(i.owner))
    opts.append(button("Открыть", () => openPanel("pocket-" + i.id)));
  if (
    i.kind === "pouch" &&
    !i.reinforced &&
    ["pack", "equipped"].includes(i.owner) &&
    belongs(state, "pack").some((it) => it.kind === "clasp")
  ) {
    opts.append(
      button("Установить пряжку", () => {
        if (reinforce(state, i)) changed("Сумка усилена. Вместимость · " + bagCapacity(i));
      }),
    );
  }
  if (i.owner !== "pack" && i.owner !== "equipped")
    opts.append(
      button("В рюкзак", () => {
        view.tab = "pack";
        transferTo(i, "pack");
      }),
    );
  if (
    i.owner === "pack" &&
    (view.modal === "chest" ||
      view.modal === "cache" ||
      (view.modal === "vault" && state.mine.locker) ||
      view.modal.startsWith("pocket-") ||
      state.kills[view.modal])
  )
    opts.append(button("Положить", () => transferTo(i, view.modal)));
  div.append(opts);
}
function equipment(owner = "equipped") {
  const box = el("div", "inventory-list");
  for (const i of belongs(state, owner)) {
    const b = button(itemName(i) + " · " + itemWeightLabel(i), () => choose(i), "row");
    b.style.cssText = "width:100%;margin-bottom:3px;text-align:left";
    const img = new Image();
    img.src = iconURL(i.kind, i.q);
    b.prepend(img);
    box.append(b);
  }
  return box;
}
export function openPanel(id: string) {
  if (id === "guard") {
    id = guardOwner();
    view.tab = "pack";
  }
  packList = false;
  view.modal = id;
  view.selected = 0;
  if (["chest", "scout", "raider", "foreman", "cache", "vault"].includes(id) || id.startsWith("pocket-"))
    view.tab = "pack";
  drawUI();
}
function renderPanel() {
  const box = $("#overlay"),
    c = $("#content");
  box.hidden = !view.modal;
  if (!view.modal) return;
  c.replaceChildren();
  $("#close").hidden = view.modal === "defeat";
  const titles: Record<string, string> = {
    foreman: "Тело штейгера",
    vault: "Ящик штейгера",
    forge: "Старый горн",
    copperVein: "Медная жила",
    ironVein: "Железная жила",
    cache: "Тайник · " + currentSpot(state).name,
    rest: "Остаться до утра?",
    merchant: "Лавка скупщика",
    bench: "Швейный стол",
    chest: "Деревянный сундук",
    scout: "Тело дозорного",
    raider: "Тело мародёра",
    help: "Управление",
    journal: "Путевой журнал",
    restart: "Начать заново?",
    defeat: "Ты пал в бою",
  };
  $("#modalTitle").textContent = titles[view.modal] || "Поясная сумка";
  if (view.modal === "shaft") {
    $("#modalTitle").textContent = "Шахтный подъёмник";
    shaftPanel(c);
    return;
  }
  if (view.modal.startsWith("guard:")) {
    $("#modalTitle").textContent = "Вещи смотрителя";
    c.append(
      surface(view.modal, true),
      el("p", "note", "Забери вещи двойным кликом. При новом спуске незакреплённый этаж сменится."),
    );
    return;
  }
  if (view.modal === "forge") {
    forgePanel(c);
    return;
  }
  if (view.modal === "copperVein" || view.modal === "ironVein") {
    veinPanel(c, view.modal === "ironVein" ? "iron" : "copper");
    return;
  }
  if (view.modal === "vault" && !state.mine.locker) {
    lockedPanel(c);
    return;
  }
  if (
    ["chest", "scout", "raider", "foreman", "cache", "vault"].includes(view.modal) ||
    view.modal.startsWith("pocket-")
  ) {
    c.append(surface(view.modal, true));
    const bag = state.items.find((i) => "pocket-" + i.id === view.modal);
    c.append(
      el(
        "p",
        "sub",
        bag
          ? "Занято " + belongs(state, view.modal).length + " из " + bagCapacity(bag) + " мест."
          : "Перетащи вещь в рюкзак или забери двойным кликом.",
      ),
    );
    return;
  }
  if (view.modal === "rest") {
    c.append(
      el(
        "p",
        "note",
        "К утру придёт новый дозор. Оставленная на телах добыча и содержимое тайника исчезнут. Вещи в рюкзаке, на герое и в доме сохранятся.",
      ),
    );
    c.append(
      button("Встретить новый день", restUntilMorning, "primary"),
      button("Назад", () => openPanel("merchant")),
    );
    return;
  }
  if (view.modal === "merchant") {
    const spare = button("Купить кирку · 4 монеты · " + kilograms(grams.pick) + " кг", () => {
      if (state.money < 4) return;
      if (!takePick(state, "merchant")) return say(tooHeavy, false);
      changed("Куплена шахтёрская кирка.");
    });
    spare.disabled = state.money < 4;
    c.append(spare);
    if (state.visited) c.append(button("Ночлег до утра", () => openPanel("rest"), "overnight"));
    c.append(el("div", "sub", "Скупщик осматривает твой рюкзак."));
    const items = belongs(state, "pack");
    for (const i of items) {
      const row = el("div", "row"),
        img = new Image();
      img.src = iconURL(i.kind, i.q);
      const b = button("Продать · " + price(i), () => {
        if (sell(state, i)) {
          tone(720, 0.12, 1120);
          changed("Продано · " + itemName(i) + " (+" + price(i) + ")");
        } else say("Сначала опустоши сумку.", false);
      });
      row.append(img, el("span", "", itemName(i) + " · " + itemWeightLabel(i)), b);
      c.append(row);
    }
    if (!items.length) c.append(el("p", "note", "Пока нечего продать."));
    const b = button(
      "Купить материалы · 6 монет",
      () => {
        if (buy(state)) {
          changed("Куплено: две кожи и нить.");
          tone(480, 0.08, 320);
        } else say(tooHeavy, false);
      },
      "primary",
    );
    b.disabled = state.money < 6;
    c.append(b, el("p", "sub", "Две кожи и одна нить · " + kilograms(2 * grams.leather + grams.thread) + " кг."));
    return;
  }
  if (view.modal === "bench") {
    const [ordinary, exceptional, perfect] = odds(state);
    const pack = belongs(state, "pack"),
      skin = pack.filter((i) => i.kind === "leather").length,
      n = pack.filter((i) => i.kind === "thread").length;
    const img = new Image();
    img.style.cssText = "width:54px;height:54px;float:right;image-rendering:pixelated";
    img.src = iconURL("pouch", 1);
    c.append(
      img,
      el("h3", "", "Поясная сумка"),
      el("p", "note", "Кожа " + skin + "/2 · Нить " + n + "/1"),
      el(
        "p",
        "sub",
        "Обычная · " + ordinary + "%　 Exceptional · " + exceptional + "%　 Perfect · " + perfect + "%",
      ),
      el("p", "sub", "Качество определяет вместимость: 3, 4 или 5 мелких вещей."),
    );
    const b = button(
      "Сшить сумку",
      () => {
        const freshClue = !state.clue;
        const i = craft(state);
        if (i) {
          if (freshClue) state.log.push("Мастер оставил записку. " + currentSpot(state).hint);
          tone(522, 0.18, 784);
          changed("Сшита " + itemName(i) + ". Шитьё +1.");
        }
      },
      "primary",
    );
    b.disabled = skin < 2 || n < 1;
    c.append(b);
    if (state.result) c.append(el("div", "outcome", "Последняя работа · " + state.result));
    if (!state.clue) c.append(el("p", "note", "Мастер делится слухами с теми, кто умеет шить."));
    if (wearing(state, "thimble"))
      c.append(el("p", "note", "Золотой напёрсток даёт +10 п. п. к шансу Perfect."));
    return;
  }
  if (view.modal === "restart") {
    c.append(
      el("p", "note", "Текущее сохранение будет заменено. Ты вернёшься к воротам с начальным снаряжением."),
      button("Новая игра", resetGame),
      button("Продолжить", closePanel),
    );
    return;
  }
  if (view.modal === "journal") {
    for (const line of state.log.slice().reverse()) c.append(el("div", "entry", line));
    return;
  }
  if (view.modal === "defeat") {
    c.append(
      el(
        "p",
        "note",
        "Стража подберёт тебя у дороги. Помощь стоит до трёх монет. Снаряжение останется при тебе.",
      ),
      button("Вернуться к воротам", recoverAtGate, "primary"),
    );
    return;
  }
  const guide = el("div", "guide");
  for (const line of [
    "В старой штольне выбери спуск на этаж 1. Вниз ведёт новая выработка, вверх — знакомая. Закрепи этаж после боя, чтобы вернуться к нему.",
    "Клик по земле — идти. Клик по подписи — подойти. На фигурке врага второй клик начинает бой. Чтобы отойти, кликни по дороге.",
    "Вещи в сундуке можно сдвигать. Перетащи находку в рюкзак или забери двойным кликом. Выбери вещь, чтобы надеть её.",
    "Вернись к скупщику, чтобы продать добычу и восстановить здоровье. За соседним столом можно шить.",
    "Экипировка и содержимое сумок входят в переносимый вес. Лишнее можно оставить в домашнем сундуке.",
    "Игра сохраняется в этом браузере. Esc закрывает окно.",
  ])
    guide.append(el("p", "", line));
  const a = el("a", "", "Скачать игру для браузера");
  a.href = location.href;
  a.download = "Okraina-Brita.html";
  guide.append(a);
  guide.append(
    el("p", ""),
    button("Начать заново", () => openPanel("restart")),
  );
  c.append(guide);
}
function resetGame() {
  const fresh = gameState();
  if (!storeGame(fresh)) {
    say("Не удалось начать заново. Проверь доступ к хранилищу.", false);
    return;
  }
  // The visibilitychange autosave during reload must also see the new game.
  Object.assign(state, fresh);
  location.reload();
}
function restUntilMorning() {
  if (view.modal !== "rest" || !state.visited) return;
  advanceDay(state);
  resetActors();
  view.points.cache = currentSpot(state);
  view.modal = "";

  view.tab = "pack";
  view.selected = 0;
  paintMarks();
  changed("День " + state.day + ". На тракте снова слышны шаги.");
}
function renderTrail() {
  $("#day").textContent = "День " + state.day;
  const trail = $("#trail");
  trail.replaceChildren();
  if (view.fight) {
    combatPanel(trail);
    return;
  }
  if (state.region === "mine") {
    miningTrail(trail);
    return;
  }
  const heading = state.found ? "Тайник открыт" : state.clue ? "Записка мастера" : "Слухи у ворот";
  const message = state.found
    ? "Скупщик у ворот предлагает ночлег. Утром на тракте появится новый дозор."
    : state.clue
      ? currentSpot(state).hint
      : "Сшей поясную сумку. Говорят, у мастера есть наводка на тайник.";
  trail.append(el("small", "", heading), el("div", "sub", message));
  if (state.clue && !state.found) trail.append(button("Искать тайник", () => startInteraction("cache")));
  if (state.found) trail.append(button("К скупщику", () => startInteraction("merchant")));
}
let packList = false;
export function drawUI() {
  drawHUD();
  const weight = carriedGrams(state);
  const remaining = carryLimit - weight;
  const load = $("#carry-weight");
  load.textContent = "Вес " + kilograms(weight) + " / " + kilograms(carryLimit) + " кг";
  load.title = remaining >= 0 ? "Можно взять ещё " + kilograms(remaining) + " кг"
    : "Перегруз " + kilograms(-remaining) + " кг. Часть вещей можно оставить в сундуке.";
  load.classList.toggle("overweight", remaining < 0);
  renderTrail();
  const toggle = $("#listToggle");
  toggle.hidden = view.tab !== "pack" || !belongs(state, "pack").length;
  toggle.textContent = packList ? "Раскладка" : "Список";
  toggle.onclick = () => {
    packList = !packList;
    drawUI();
  };
  document
    .querySelectorAll<HTMLElement>("[data-tab]")
    .forEach((b) => b.classList.toggle("active", b.dataset.tab === view.tab));
  $("#bagarea").replaceChildren(
    view.tab === "equipped" ? equipment() : packList && !toggle.hidden ? equipment("pack") : surface("pack"),
  );
  renderPanel();
  renderActions();
}
export function bindUI() {
  $("#close").onclick = closePanel;
  $("#guide").onclick = () => {
    if (state.hp > 0) view.modal === "help" ? closePanel() : openPanel("help");
  };
  $("#journal").onclick = () => {
    if (state.hp > 0) view.modal === "journal" ? closePanel() : openPanel("journal");
  };
  $("#audio").onclick = () => {
    view.sound = !view.sound;
    $("#audio").textContent = view.sound ? "♪" : "♫";
    $("#audio").setAttribute("aria-label", view.sound ? "Выключить звук" : "Включить звук");
    tone(440, 0.1, 660);
    say(view.sound ? "Звук включён" : "Звук выключен", false);
  };
  $("#labels").onclick = () => {
    view.labels = !view.labels;
    $("#labels").textContent = "Подписи · " + (view.labels ? "вкл" : "выкл");
    paintMarks();
  };
  document.querySelectorAll<HTMLElement>("[data-tab]").forEach(
    (b) =>
      (b.onclick = () => {
        view.tab = b.dataset.tab === "equipped" ? "equipped" : "pack";
        view.selected = 0;
        drawUI();
      }),
  );
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closePanel();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) save();
  });
  if (state.hp <= 0) view.modal = "defeat";
  document.addEventListener("keydown", (event) => {
    if (event.code === "Space" && view.fight) {
      event.preventDefault();
      raiseGuard();
    }
  });
}

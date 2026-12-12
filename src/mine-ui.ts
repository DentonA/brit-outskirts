import { state, view, tone, save, say } from "./session.ts";
import { el, button, $ } from "./dom.ts";
import { enemyDelay } from "./play.ts";
import { changed, openPanel } from "./ui.ts";
import { iconURL } from "./sprites.ts";
import { goods, type Kind } from "./items.ts";
import { tooHeavy, belongs, wearing, equip, itemName } from "./model.ts";
import { currentFloor } from "./dungeon/floor-state.ts";
import type { Metal } from "./dungeon/types.ts";
import { depthTrail, travel } from "./dungeon-ui.ts";
import {
  takePick,
  smithOdds,
  forgeRecipes,
  extractOre,
  oreStock,
  smith,
  forgeMaterials,
  unlockVault,
  type Recipe,
} from "./mining.ts";
function toolButton(name: string, action: () => void) {
  return button(name, action, "primary");
}
function labeledArt(kind: Kind, heading: string, subtitle: string) {
  const row = el("div", "craft-intro");
  const img = new Image();
  img.src = iconURL(kind);
  const text = el("div");
  text.append(el("h3", "", heading), el("div", "sub", subtitle));
  row.append(img, text);
  return row;
}
function swingPosition() {
  return (1 - Math.cos((view.clock - view.workStart) * 3.1)) / 2;
}
function richBand() {
  return wearing(state, "lantern") ? [0.48, 0.87] : [0.59, 0.79];
}
export function updateActionMeter() {
  const pointer = document.querySelector<HTMLElement>("#swingPointer");
  if (pointer) {
    pointer.style.left = swingPosition() * 100 + "%";
    $<HTMLButtonElement>("#oreStrike").disabled = view.clock < view.nextOreStrike;
  }
  if (!view.fight) return;
  const guard = document.querySelector<HTMLButtonElement>("#guardButton");
  if (!guard) return;
  guard.disabled = view.clock < view.guardReady;
  const phase = (view.clock - view.lastEnemyHit) / enemyDelay(view.fight);
  $("#enemyWindup").style.width = Math.min(100, phase * 100) + "%";
  $("#windupText").textContent =
    view.clock <= view.guardUntil ? "Ты держишь блок" : phase > 0.65 ? "Замах!" : "Противник готовит удар";
}
export function raiseGuard() {
  if (!view.fight || view.clock < view.guardReady) return;
  view.guardUntil = view.clock + 0.74;
  view.guardReady = view.clock + 1.35;
  tone(190, 0.08, 265);
  updateActionMeter();
}
export function combatPanel(panel: HTMLElement) {
  panel.append(el("small", "", "Бой · " + view.points[view.fight].name));
  const wind = el("div", "sub", "Противник готовит удар");
  wind.id = "windupText";
  const bar = el("div", "windup"),
    fill = el("i");
  fill.id = "enemyWindup";
  bar.append(fill);
  const guard = toolButton("Блок · пробел", raiseGuard);
  guard.id = "guardButton";
  panel.append(wind, bar, guard, el("div", "sub", "Блокируй в конце замаха. Клик по земле прерывает бой."));
}
export function veinPanel(panel: HTMLElement, kind: Metal) {
  const info =
    kind === "iron" ? "В серой породе видны жилки железа." : "Сквозь породу проступает красноватая медь.";
  panel.append(labeledArt(kind, goods[kind][0], info));
  if (!wearing(state, "pick")) {
    const pick = belongs(state, "pack").find((i) => i.kind === "pick");
    if (pick) {
      panel.append(
        toolButton("Взять кирку в руку", () => {
          equip(state, pick);
          changed("Кирка в руке.");
        }),
      );
    } else if (!state.mine.loanTaken) {
      panel.append(
        el("p", "note", "У стены прислонена старая кирка."),
        toolButton("Поднять кирку", () => {
          if (state.mine.loanTaken) return;
          if (!takePick(state, "mine")) return say(tooHeavy, false);
          changed("Подобрана шахтёрская кирка.");
        }),
      );
    } else {
      panel.append(el("p", "note", "Нужна кирка. Ещё одну носит штейгер, а скупщик продаёт запасные."));
    }
    return;
  }
  panel.append(el("p", "sub", "Осталось участков породы · " + oreStock(state)[kind]));
  if (!oreStock(state)[kind]) {
    panel.append(el("p", "note", "После ночлега можно будет работать дальше."));
    return;
  }
  const meter = el("div", "swing-meter"),
    zone = el("i", "rich-zone"),
    needle = el("i", "swing-pointer");
  const [left, right] = richBand();
  zone.style.left = left * 100 + "%";
  zone.style.width = (right - left) * 100 + "%";
  needle.id = "swingPointer";
  meter.append(zone, needle);
  const strikeOre = toolButton("Ударить киркой", () => {
    if (view.clock < view.nextOreStrike) return;
    const pos = swingPosition(),
      count = extractOre(state, kind, pos >= left && pos <= right);
    if (!count) return say(tooHeavy, false);
    view.workStart = view.clock;
    view.nextOreStrike = view.clock + 0.24;
    tone(180, 0.13, count === 2 ? 610 : 300);
    changed((count === 2 ? "Точное попадание! " : "") + goods[kind][0] + " ×" + count + " в рюкзаке.");
  });
  strikeOre.id = "oreStrike";
  strikeOre.disabled = view.clock < view.nextOreStrike;
  panel.append(
    el("p", "note", "Ударь в золотом секторе, чтобы получить два куска руды за один удар."),
    meter,
    strikeOre,
  );
}
export function forgePanel(panel: HTMLElement) {
  const [ordinary, exceptional, perfect] = smithOdds(state);
  panel.append(el("p", "sub", "Кузнечное дело · " + state.mine.smithing));
  for (const kind of Object.keys(forgeRecipes) as Recipe[]) {
    const recipe = forgeRecipes[kind];
    const cost = Object.entries(recipe.cost)
      .map(
        ([k, n]) =>
          goods[k as Metal][0] + " " + belongs(state, "pack").filter((i) => i.kind === k).length + "/" + n,
      )
      .join(" · ");
    panel.append(labeledArt(kind, goods[kind][0], cost));
    const note =
      kind === "blade"
        ? "Урон по качеству · 9 / 11 / 14. Обычный " +
          ordinary +
          "%, Exceptional " +
          exceptional +
          "%, Perfect " +
          perfect +
          "%."
        : "Усиливает поясную сумку. Выбери сумку, чтобы установить пряжку.";
    const action = toolButton(recipe.name, () => {
      const item = smith(state, kind);
      if (item) {
        tone(285, 0.12, 585);
        changed("Готово · " + itemName(item) + ". Кузнечное дело +1.");
      }
    });
    action.disabled = !forgeMaterials(state, kind);
    panel.append(el("p", "note", note), action);
  }
}
export function lockedPanel(panel: HTMLElement) {
  panel.append(
    el("p", "note", "На замке выбита кирка. Похоже, хозяин ящика всё ещё где-то в шахте."),
    toolButton("Открыть ключом", () => {
      if (unlockVault(state)) {
        tone(330, 0.22, 720);
        changed("Ключ повернулся. Крышка ящика открыта.");
      } else say("Подходящего ключа при себе нет.", false);
    }),
  );
}
export function miningTrail(panel: HTMLElement) {
  const floor = currentFloor(state.dungeon);
  if (floor) return depthTrail(panel, floor);
  panel.append(
    button("Спуститься на этаж 1", () => travel("down"), "primary"),
    button("Подъёмник и этажи", () => openPanel("shaft")),
  );
  panel.append(
    el("small", "", "Шахтёрская артель"),
    el("div", "sub", "Кузнечное дело · " + state.mine.smithing),
  );
  if (!state.mine.loanTaken)
    panel.append(el("p", "note", "У жилы оставили кирку. От рельсов к ней ведут медные сколы."));
  else if (!state.mine.smithing)
    panel.append(
      el("p", "note", "Горн ещё горяч. Для первого тесака понадобятся две железные руды и одна медная."),
    );
  else
    panel.append(
      el(
        "p",
        "note",
        state.mine.locker
          ? "У скупщика можно продать руду и готовые изделия."
          : "На запертом ящике стоит клеймо штейгера.",
      ),
    );
}
export function recoverAtGate() {
  if (state.hp > 0) return;
  const fare = Math.min(3, state.money);
  state.money -= fare;
  state.hp = 36;
  state.dungeon.depth = 0;
  state.region = "surface";
  state.x = 650;
  state.y = 360;
  state.log.push("Стража доставила тебя к воротам. Плата за помощь · " + fare + ".");
  save();
  location.reload();
}

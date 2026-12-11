import { MAX_DEPTH, isOpen } from "#dungeon/generator.js";
import { createDungeon, currentFloor, takeStairs, replenish } from "#dungeon/floor-state.js";
import { anchorLimit, anchors, anchorFloor, releaseAnchor } from "#dungeon/anchors.js";
import { liftReach, blueprint, buildLift, destinations, ride } from "#dungeon/elevator.js";
import { paintDepth } from "#dungeon/renderer.js";

// Bridge between the legacy game (state, actors, items, panels) and dungeon modules.
const siteTitles = {
  up: "Наверх", down: "Глубже", copperVein: "Медная жила",
  ironVein: "Железная жила", guard: "Смотритель"
};

function guardOwner() {
  return "guard:" + state.dungeon.depth;
}

function prepareDepth() {
  const floor = currentFloor(state.dungeon);
  actors.guard = floor.guard;
  paintDepth(underground, floor, mineArt);
  const { rooms, sites } = floor.layout;
  return Object.fromEntries(Object.entries(sites).map(([id, index]) => {
    const { x, y } = rooms[index];
    return [id, { x, y, name: siteTitles[id] }];
  }));
}

function placeGuardGear(floor) {
  const owner = guardOwner();
  state.items = state.items.filter(item => item.owner !== owner);
  floor.guard.equipment.forEach((kind, index) => {
    makeItem(state, kind, owner, 18 + index % 3 * 31, 30 + Math.floor(index / 3) * 40);
  });
}

function travel(direction, target) {
  if (fight || state.hp <= 0) return;
  const dungeon = state.dungeon;
  if (direction === "lift") {
    if (!ride(dungeon, target)) return;
  } else {
    const previous = dungeon.sequence;
    const floor = takeStairs(dungeon, direction);
    if (previous !== dungeon.sequence) placeGuardGear(floor);
  }

  const floor = currentFloor(dungeon);
  if (floor) {
    points = prepareDepth();
    const landing = direction === "up" ? points.down : points.up;
    state.x = landing.x;
    state.y = landing.y + 16;
  } else {
    delete actors.guard;
    paintMine(underground);
    points = miningSites;
    state.x = 480;
    state.y = 324;
  }
  state.visited = true;
  resetScene(floor ? "Этаж " + floor.depth + (floor.anchored ? " · закреплён" : " · выработка") : "Старая штольня");
}

function depthTrail(panel, floor) {
  const d = state.dungeon;
  const used = anchors(d).length;
  panel.append(el("small", "", "Этаж " + d.depth + " из " + MAX_DEPTH),
    el("div", "sub", "Seed " + floor.seed + " · Закреплено " + used + "/" + anchorLimit(d)));
  if (floor.anchored) {
    panel.append(el("div", "note", floor.station ? "Станция работает." : "Этаж закреплён."));
  } else if (floor.guard.hp > 0) {
    panel.append(el("div", "note", "Победи смотрителя, чтобы закрепить этаж."));
  } else if (used < anchorLimit(d)) {
    panel.append(button("Закрепить этаж", () => {
      if (anchorFloor(d)) changed("Путевой камень установлен.");
    }, "primary"));
  } else {
    panel.append(el("div", "note", "Нет свободных камней. Освободи один в меню шахты."));
  }
  panel.append(button("Подъёмник и этажи", () => openPanel("shaft")));
}

function shaftPanel(panel) {
  const d = state.dungeon;
  const floor = currentFloor(d);
  const reach = liftReach(d);
  const title = reach ? "Подъёмник до этажа " + reach : "Подъёмник ещё не построен";
  panel.append(el("strong", "", title));
  const plan = blueprint(d);
  if (plan) {
    const cost = Object.entries(plan.cost).map(([kind, count]) => {
      const stock = belongs(state, "pack").filter(item => item.kind === kind).length;
      return goods[kind][0] + " " + stock + "/" + count;
    });
    const label = floor ? "Построить станцию" : "Построить до этажа " + plan.reach;
    panel.append(el("p", "note", cost.join(" · ")), button(label, () => {
      if (buildLift(d, state.items)) changed("Строительство завершено.");
      else say("В рюкзаке не хватает руды.", false);
    }, "primary"));
  } else if (floor && !floor.station) {
    panel.append(el("p", "note", floor.anchored
      ? "Улучши подъёмник в старой штольне до этой глубины."
      : "Для установки станции сначала закрепи этаж."));
  }
  for (const target of destinations(d)) {
    panel.append(button(target === 0 ? "В старую штольню" : "Ехать на этаж " + target, () => travel("lift", target), "overnight"));
  }
  panel.append(el("p", "note", "На каждом пятом этаже открывается новое место для камня. Снятие камня разбирает станцию без возврата руды."));
  for (const stop of anchors(d)) {
    const row = el("div", "row");
    const release = button("Снять камень", () => {
      if (confirm("Снять камень с этажа " + stop.depth + "? Следующий спуск создаст новый этаж.")) {
        if (releaseAnchor(d, stop.depth)) changed("Камень освобождён.");
      }
    });
    row.append(el("span", "", "Этаж " + stop.depth + (stop.station ? " · станция" : "")), release);
    panel.append(row);
  }
}

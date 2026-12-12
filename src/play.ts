import { state, view, actors, home, surfaceSites, underground, say, save, tone } from "./session.ts";
import { $ } from "./dom.ts";
import { context2D } from "./canvas.ts";
import { currentFloor } from "./dungeon/floor-state.ts";
import { isOpen } from "./dungeon/generator.ts";
import { currentSpot, discover, drawEffects } from "./expedition.ts";
import { miningSites, weaponDamage } from "./mining.ts";
import { goods, type Slot } from "./items.ts";
import { belongs, wearing, type Position, type GameState } from "./model.ts";
import { paintWorld, paintFront, isWalkable } from "./world.ts";
import { paintMine, drawMineEntrance, mineWalkable, drawMineLighting } from "./mine-art.ts";
import { drawPerson, drawChest } from "./sprites.ts";
import { guardOwner, prepareDepth, travel } from "./dungeon-ui.ts";
import { updateActionMeter } from "./mine-ui.ts";
import { changed, drawUI, closePanel, openPanel } from "./ui.ts";

const canvas = $<HTMLCanvasElement>("#world");
const ctx = context2D(canvas);
const back = document.createElement("canvas");
let path: Position[] = [];
let destination: Position | null = null;
let pending = "",
  hoverTarget = "",
  selectedTarget = "";
let lastHeroHit = 0,
  face = 1,
  lastLabels = -1;
export function startGame() {
  back.width = 960;
  back.height = 580;
  paintWorld(back);
  drawMineEntrance(context2D(back), 480, 220);
  ctx.imageSmoothingEnabled = false;
  const floor = currentFloor(state.dungeon);
  if (floor) view.points = prepareDepth(floor);
  else paintMine(underground);
  rebuildGrid();
  initMarks();
  drawUI();
  requestAnimationFrame(loop);
}
function onMap(id: string) {
  return Object.hasOwn(view.points, id);
}
function walkable(x: number, y: number) {
  const floor = currentFloor(state.dungeon);
  if (floor) return isOpen(floor.layout, x, y);
  return state.region === "mine" ? mineWalkable(x, y) : isWalkable(x, y);
}
const point = (id: string) => actors[id] || view.points[id],
  distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y);
const step = 8,
  cols = 120,
  rows = 73;
const walkGrid = new Uint8Array(cols * rows);
function rebuildGrid() {
  for (let n = 0; n < walkGrid.length; n++)
    walkGrid[n] = Number(walkable((n % cols) * step, Math.floor(n / cols) * step));
}
function changeRegion(region: GameState["region"]) {
  const entering = region === "mine";
  state.region = region;
  state.x = entering ? 160 : 480;
  state.y = entering ? 432 : 238;
  view.points = entering ? miningSites : surfaceSites;
  resetScene(entering ? "Ты спустился в старую штольню." : "Ты вернулся на южный тракт.");
}
export function resetScene(message: string) {
  path = [];
  pending = "";
  destination = null;
  view.fight = "";
  selectedTarget = "";
  hoverTarget = "";
  view.modal = "";
  view.selected = 0;
  rebuildGrid();
  initMarks();
  changed(message);
}
function gridNear(x: number, y: number) {
  const cx = Math.round(x / step),
    cy = Math.round(y / step);
  let best = -1,
    score = Infinity;
  for (let yy = Math.max(0, cy - 12); yy < Math.min(rows, cy + 13); yy++)
    for (let xx = Math.max(0, cx - 12); xx < Math.min(cols, cx + 13); xx++) {
      let n = yy * cols + xx,
        d = (xx * step - x) ** 2 + (yy * step - y) ** 2;
      if (walkGrid[n] && d < score) {
        score = d;
        best = n;
      }
    }
  return best;
}
function route(x: number, y: number) {
  const start = gridNear(state.x, state.y),
    end = gridNear(x, y);
  if (start < 0 || end < 0) return null;
  const prev = new Int32Array(cols * rows);
  prev.fill(-1);
  prev[start] = start;
  const queue = [start];
  for (let j = 0; j < queue.length && prev[end] === -1; j++) {
    let i = queue[j];
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [-1, 1],
      [1, -1],
      [-1, -1],
    ]) {
      let xx = (i % cols) + dx,
        yy = Math.floor(i / cols) + dy,
        n = yy * cols + xx;
      if (xx < 0 || xx >= cols || yy < 0 || yy >= rows || !walkGrid[n] || prev[n] !== -1) continue;
      if (dx && dy && (!walkGrid[i + dx] || !walkGrid[i + dy * cols])) continue;
      prev[n] = i;
      queue.push(n);
    }
  }
  if (prev[end] === -1) return null;
  const arr: Position[] = [];
  for (let i = end; i !== start; i = prev[i])
    arr.push({ x: (i % cols) * step, y: Math.floor(i / cols) * step });
  return arr.reverse();
}

function go(x: number, y: number, id = "") {
  if (state.hp <= 0) return;
  view.fight = "";
  pending = "";
  selectedTarget = "";
  closePanel();
  const p = route(x, y);
  if (!p) {
    path = [];
    destination = null;
    say("Отсюда не пройти.", false);
    return;
  }
  path = p;
  pending = id;
  destination = p.at(-1) || null;
  if (!path.length) arrive();
}
export function startInteraction(id: string) {
  if (!onMap(id)) return;
  const p = point(id);
  go(p.x, p.y + (id === "bench" ? 18 : 15), id);
}
function arrive() {
  destination = null;
  if (!pending) return;
  const id = pending;
  pending = "";
  if (distance(state, point(id)) > 56) {
    say("Подойди ближе.", false);
    return;
  }
  if (id === "up" || id === "down") {
    travel(id);
    return;
  }
  if (id === "mineGate" || id === "mineExit") {
    changeRegion(id === "mineGate" ? "mine" : "surface");
    return;
  }
  if (actors[id] && actors[id].hp > 0) {
    view.fight = id;
    view.guardReady = view.clock;
    view.guardUntil = -1;
    lastHeroHit = view.clock - 0.5;
    view.lastEnemyHit = view.clock;
    selectedTarget = id;
    say("Бой · " + view.points[id].name + ". Клик по земле — отойти.", false);
    drawUI();
    return;
  }
  view.workStart = view.clock;
  openPanel(id);
  if (id === "merchant" && state.hp < 36) {
    state.hp = 36;
    say("У городских ворот ты перевёл дух.");
    drawUI();
  }
  if (id === "chest") {
    state.visited = true;
    save();
    tone(125, 0.22, 67);
  }
  if (id === "cache" && discover(state)) {
    changed("Тайник найден. Внутри — " + goods[currentSpot(state).reward][0].toLowerCase() + ".");
    tone(392, 0.32, 880);
  }
}
function strike() {
  if (!view.fight) return;
  const a = actors[view.fight];
  if (view.clock - lastHeroHit > 0.82) {
    lastHeroHit = view.clock;
    const hit = weaponDamage(state);
    a.hp = Math.max(0, a.hp - hit);
    tone(138, 0.07, 75);
    if (a.hp <= 0) {
      const id = view.fight;
      state.visited = true;
      if (id !== "guard") state.kills[id] = { x: a.x, y: a.y };
      view.fight = "";
      save();
      say("Повержен " + view.points[id].name.toLowerCase() + ". Можно осмотреть вещи.");
      openPanel(id);
      return;
    }
  }
  if (view.clock - view.lastEnemyHit > enemyDelay(view.fight)) {
    view.lastEnemyHit = view.clock;
    const defense = (wearing(state, "jade") ? 2 : 0) + (wearing(state, "vest") ? 1 : 0);
    const damage: Record<string, number> = {
      scout: 3,
      raider: 6,
      foreman: 10,
      guard: 3 + Math.floor(state.dungeon.depth / 5),
    };
    const incoming = damage[view.fight];
    if (view.clock <= view.guardUntil) {
      say("Блок! Удар пришёлся в защиту.", false);
      tone(460, 0.09, 200);
    } else state.hp = Math.max(0, state.hp - Math.max(1, incoming - defense));
    save();
    drawHUD();
    if (!state.hp) {
      view.fight = "";
      pending = "";
      path = [];
      save();
      openPanel("defeat");
    }
  }
}
export function enemyDelay(id: string) {
  const delay: Record<string, number> = { scout: 1.05, raider: 1.55, foreman: 1.85, guard: 1.6 };
  return delay[id];
}
function isFallen(role: string) {
  return role === "guard" ? actors.guard.hp === 0 : !!state.kills[role];
}
function styleFor(role: string) {
  const owner = role === "guard" ? guardOwner() : role;
  const gear = belongs(state, role === "hero" ? "equipped" : owner);
  const slot = (k: Slot) => gear.find((i) => goods[i.kind][2] === k)?.kind || "";
  return {
    role,
    torso: slot("body"),
    weapon: slot("hand"),
    head: slot("head"),
    bag: !!slot("belt"),
    pants: !!slot("legs"),
    boots: !!slot("feet"),
    facing: role === "hero" ? face : -1,
    moving: role === "hero" ? !!path.length : !!actors[role]?.moving,
    attacking:
      !!view.fight &&
      (role === "hero" || view.fight === role) &&
      view.clock - (role === "hero" ? lastHeroHit : view.lastEnemyHit) < 0.28,
    dead: role === "hero" ? state.hp <= 0 : isFallen(role),
  };
}
export function drawHUD() {
  const pc = context2D($<HTMLCanvasElement>("#portrait"));
  pc.clearRect(0, 0, 52, 55);
  drawPerson(pc, 27, 51, styleFor("hero"), 0);
  $("#hptext").textContent = "Здоровье " + state.hp + " / 36";
  $("#hpbar").style.width = (state.hp / 36) * 100 + "%";
  $("#money").textContent = String(state.money);
  $("#skill").textContent = String(state.skill);
  $("#latest").textContent = state.log.at(-1) ?? "";
  $("#place").textContent = state.dungeon.depth
    ? "Штольня · этаж " + state.dungeon.depth
    : state.region === "mine"
      ? "Старая штольня"
      : state.x < 160
        ? "Берег реки"
        : state.x > 680
          ? "Южные ворота"
          : state.x < 370
            ? "Старый дом"
            : "Южный тракт";
}
export function initMarks() {
  canvas.setAttribute(
    "aria-label",
    state.region === "mine" ? "Игровая карта старой штольни" : "Игровая карта окраины Брита",
  );
  $("#marks").replaceChildren();
  for (const id of Object.keys(view.points)) {
    const b = document.createElement("button");
    b.className = "mark" + (actors[id] ? " enemy" : "");
    b.dataset.target = id;
    b.onclick = () => startInteraction(id);
    $("#marks").append(b);
  }
}
export function paintMarks() {
  document.querySelectorAll<HTMLButtonElement>(".mark").forEach((b) => {
    const id = b.dataset.target!,
      p = point(id),
      dead = isFallen(id);
    b.hidden = id === "cache" && !state.clue;
    b.style.left = p.x / 9.6 + "%";
    b.style.top = (p.y - (dead ? 12 : id === "bench" ? 24 : id === "chest" ? 29 : 48)) / 5.8 + "%";
    const label = dead ? "Тело · " + view.points[id].name : view.points[id].name;
    if (b.textContent !== label) b.textContent = label;
    b.classList.toggle("faded", !view.labels && hoverTarget !== id);
  });
}
function ring(x: number, y: number, r: number, c: string) {
  ctx.strokeStyle = c;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.ellipse(x, y, r, r * 0.44, 0, 0, Math.PI * 2);
  ctx.stroke();
}
function renderFrame() {
  const below = state.region === "mine";
  ctx.drawImage(below ? underground : back, 0, 0);
  if (!below) drawEffects(ctx, view.clock, state);
  else if (!state.dungeon.depth) drawMineLighting(ctx, view.clock);
  if (destination) ring(destination.x, destination.y, 8, "#efcf80");
  const objs = [
    {
      y: state.y,
      run: () => {
        ring(state.x, state.y, 11, view.guardUntil > view.clock ? "#89cfe7" : "#efdb9c");
        drawPerson(ctx, Math.round(state.x), Math.round(state.y), styleFor("hero"), view.clock);
      },
    },
  ];
  const chest = below ? view.points.vault : view.points.chest;
  if (chest)
    objs.push({
      y: chest.y,
      run: () => drawChest(ctx, chest.x, chest.y, below ? state.mine.locker : view.modal === "chest"),
    });
  if (!below)
    objs.push({ y: 270, run: () => drawPerson(ctx, 760, 270, { role: "merchant", facing: -1 }, view.clock) });
  for (const id in actors) {
    if (!onMap(id)) continue;
    const a = actors[id];
    objs.push({
      y: a.y,
      run: () => {
        if (id === view.fight || id === selectedTarget) ring(a.x, a.y, 12, "#d07a56");
        drawPerson(ctx, Math.round(a.x), Math.round(a.y), styleFor(id), view.clock);
        if (id === view.fight) {
          ctx.fillStyle = "#332820";
          ctx.fillRect(a.x - 14, a.y - 49, 28, 3);
          ctx.fillStyle = "#c86d53";
          ctx.fillRect(a.x - 14, a.y - 49, (28 * Math.max(0, a.hp)) / a.maxHp, 3);
        }
      },
    });
  }
  objs.sort((a, b) => a.y - b.y).forEach((o) => o.run());
  if (!below) paintFront(ctx, state.x, state.y);
  if (below && wearing(state, "lantern")) {
    const light = ctx.createRadialGradient(state.x, state.y - 20, 2, state.x, state.y - 20, 95);
    light.addColorStop(0, "#ffcc6b55");
    light.addColorStop(1, "#ffcc6b00");
    ctx.fillStyle = light;
    ctx.fillRect(state.x - 95, state.y - 115, 190, 190);
  }
  if (view.clock - lastLabels > 0.05) {
    paintMarks();
    updateActionMeter();
    lastLabels = view.clock;
  }
}
let previous = performance.now();
function loop(time: number) {
  const dt = Math.min(0.5, (time - previous) / 1000);
  previous = time;
  view.clock += dt;
  if (state.hp > 0) {
    for (const [id, origin] of Object.entries(home)) {
      const a = actors[id];
      a.moving = false;
      if (!onMap(id) || a.hp <= 0 || view.fight === id || pending === id) continue;
      const wave = view.clock * 0.46 + (id === "scout" ? 0 : 2),
        nx = origin.x + Math.sin(wave) * (id === "scout" ? 22 : 13),
        ny = origin.y + Math.sin(wave) * 6;
      if (walkable(nx, ny)) {
        a.moving = Math.abs(Math.cos(wave)) > 0.2;
        a.x = nx;
        a.y = ny;
      }
    }
    if (path.length) {
      let budget = dt * (wearing(state, "swift") ? 140 : 100);
      while (path.length && budget > 0) {
        const p = path[0],
          d = distance(state, p);
        if (Math.abs(p.x - state.x) > 1) face = p.x >= state.x ? 1 : -1;
        if (d <= budget) {
          state.x = p.x;
          state.y = p.y;
          path.shift();
          budget -= d;
        } else {
          state.x += ((p.x - state.x) * budget) / d;
          state.y += ((p.y - state.y) * budget) / d;
          budget = 0;
        }
      }
      if (!path.length) {
        save();
        drawHUD();
        arrive();
      }
    }
    strike();
  }
  renderFrame();
  requestAnimationFrame(loop);
}
function mousePos(e: MouseEvent) {
  const r = canvas.getBoundingClientRect();
  return { x: ((e.clientX - r.left) * 960) / r.width, y: ((e.clientY - r.top) * 580) / r.height };
}
function pick(p: Position) {
  return Object.keys(view.points)
    .filter((id) => {
      if (id === "cache" && !state.clue) return false;
      const o = point(id);
      return Math.abs(o.x - p.x) < (id === "bench" ? 31 : 20) && p.y >= o.y - 43 && p.y <= o.y + 7;
    })
    .sort((a, b) => point(b).y - point(a).y)[0];
}
canvas.onpointermove = (e) => {
  hoverTarget = pick(mousePos(e)) || "";
  canvas.style.cursor = hoverTarget ? "pointer" : "crosshair";
};
canvas.onclick = (e) => {
  const p = mousePos(e),
    id = pick(p);
  if (!id) {
    go(p.x, p.y);
    return;
  }
  if (actors[id]?.hp > 0 && selectedTarget !== id) {
    selectedTarget = id;
    say(view.points[id].name + " · ещё один клик для атаки", false);
    return;
  }
  startInteraction(id);
};

import { context2D, type Context, type Point } from "./canvas.ts";
import type { Metal } from "./dungeon/types.ts";
/* A cutaway of three connected galleries. All positions are in the game's map pixels. */

const rim: Point[] = [
  [72, 367],
  [94, 330],
  [119, 325],
  [143, 293],
  [179, 274],
  [206, 277],
  [241, 257],
  [270, 244],
  [311, 252],
  [341, 242],
  [370, 246],
  [395, 263],
  [417, 260],
  [456, 235],
  [490, 229],
  [528, 200],
  [559, 204],
  [591, 183],
  [614, 157],
  [645, 145],
  [676, 153],
  [701, 128],
  [728, 123],
  [761, 135],
  [791, 125],
  [820, 144],
  [846, 146],
  [866, 168],
  [891, 179],
  [887, 202],
  [911, 223],
  [918, 258],
  [904, 286],
  [878, 300],
  [853, 322],
  [812, 329],
  [784, 350],
  [777, 369],
  [807, 382],
  [818, 400],
  [840, 409],
  [846, 432],
  [825, 454],
  [794, 465],
  [766, 488],
  [738, 483],
  [700, 509],
  [664, 508],
  [635, 527],
  [596, 517],
  [567, 523],
  [536, 504],
  [505, 500],
  [478, 473],
  [476, 447],
  [454, 429],
  [470, 411],
  [460, 392],
  [435, 384],
  [412, 390],
  [370, 414],
  [340, 418],
  [318, 440],
  [288, 443],
  [256, 462],
  [233, 456],
  [212, 480],
  [177, 486],
  [154, 477],
  [121, 481],
  [103, 465],
  [81, 461],
  [65, 437],
  [72, 420],
  [53, 394],
  [60, 377],
];
const lake: Point[] = [
  [550, 458],
  [568, 444],
  [592, 446],
  [608, 434],
  [636, 438],
  [656, 431],
  [680, 439],
  [689, 452],
  [667, 470],
  [643, 476],
  [632, 486],
  [604, 487],
  [588, 496],
  [568, 485],
  [551, 480],
  [539, 470],
];
const tracks: Point[] = [
  [153, 425],
  [234, 403],
  [303, 370],
  [379, 349],
  [460, 321],
  [541, 290],
  [621, 252],
  [707, 226],
  [788, 209],
  [866, 216],
];
const siding: Point[] = [
  [446, 327],
  [483, 340],
  [516, 363],
  [566, 376],
  [617, 394],
  [706, 419],
  [764, 418],
];
const lamps: Point[] = [
  [193, 392],
  [342, 298],
  [533, 245],
  [763, 191],
  [823, 279],
  [609, 365],
  [695, 408],
];
let seed: number;
function roll() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
}
const between = (a: number, b: number) => a + (b - a) * roll();
const pick = <T>(a: T[]) => a[Math.floor(roll() * a.length)];
function inside(p: Point[], x: number, y: number) {
  let yes = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const a = p[i],
      b = p[j];
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) yes = !yes;
  }
  return yes;
}
function mineWalkable(x: number, y: number) {
  return inside(rim, x, y) && !inside(lake, x, y);
}
function path(c: Context, p: Point[]) {
  c.beginPath();
  c.moveTo(...p[0]);
  for (let i = 1; i < p.length; i++) c.lineTo(...p[i]);
  c.closePath();
}
function shape(c: Context, color: string, p: Point[]) {
  c.fillStyle = color;
  path(c, p);
  c.fill();
}
function line(c: Context, color: string, x: number, y: number, xx: number, yy: number, w = 1) {
  c.strokeStyle = color;
  c.lineWidth = w;
  c.beginPath();
  c.moveTo(Math.round(x) + 0.5, Math.round(y) + 0.5);
  c.lineTo(Math.round(xx) + 0.5, Math.round(yy) + 0.5);
  c.stroke();
}
function px(c: Context, color: string, x: number, y: number, w = 1, h = 1) {
  c.fillStyle = color;
  c.fillRect(Math.floor(x), Math.floor(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
}
function oval(c: Context, color: string, x: number, y: number, rx: number, ry: number) {
  c.fillStyle = color;
  c.beginPath();
  c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  c.fill();
}
function rock(c: Context, x: number, y: number, w: number, h: number, colors: string[]) {
  shape(c, colors[0], [
    [x - w, y - 2],
    [x - w * 0.77, y - h * 0.62],
    [x - w * 0.3, y - h],
    [x + w * 0.57, y - h * 0.8],
    [x + w, y - h * 0.3],
    [x + w * 0.89, y + 1],
    [x + w * 0.36, y + h * 0.17],
    [x - w * 0.47, y + h * 0.13],
  ]);
  shape(c, colors[1], [
    [x - w * 0.77, y - h * 0.62],
    [x - w * 0.3, y - h],
    [x + w * 0.57, y - h * 0.8],
    [x + w * 0.17, y - h * 0.4],
    [x - w * 0.41, y - h * 0.32],
  ]);
  shape(c, colors[2], [
    [x - w * 0.41, y - h * 0.32],
    [x + w * 0.17, y - h * 0.4],
    [x + w * 0.57, y - h * 0.8],
    [x + w, y - h * 0.3],
    [x + w * 0.36, y + h * 0.17],
    [x + w * 0.19, y - h * 0.15],
  ]);
  line(c, colors[3], x - w * 0.73, y - h * 0.62, x - w * 0.31, y - h);
  line(c, colors[3], x - w * 0.31, y - h, x + w * 0.29, y - h * 0.86);
}
const shale = ["#2d3035", "#505655", "#404749", "#626965"];
const wet = ["#1b3035", "#3a5657", "#304448", "#56706c"];
function strata(c: Context) {
  px(c, "#151c22", 0, 0, 960, 580);
  for (let y = -10; y < 630; y += 26) {
    for (let x = -25; x < 1000; x += 43) {
      const xx = x + between(-12, 10),
        yy = y + between(-11, 11);
      const hue = pick([
        ["#181e24", "#232b31", "#1c252c", "#2b3338"],
        ["#182026", "#293036", "#20272b", "#30363a"],
      ]);
      rock(c, xx, yy, between(19, 40), between(14, 32), hue);
    }
  }
  for (let i = 0; i < 7400; i++) {
    const x = roll() * 960,
      y = roll() * 580;
    px(c, pick(["#252e32", "#2a3235", "#171e24", "#192329"]), x, y, between(1, 4));
  }
}
function floor(c: Context) {
  c.save();
  path(c, rim);
  c.clip();
  px(c, "#4d4a3e", 0, 0, 960, 580);
  for (let y = 115; y < 530; y += 4)
    for (let x = 45; x < 921; x += 4) {
      const light =
        Math.sin(x * 0.021 + Math.sin(y * 0.018)) + Math.cos(y * 0.039 - x * 0.013) + between(-1.3, 1.3);
      const palette = ["#3c403c", "#43453d", "#49493e", "#504c3f", "#575043", "#5b5345", "#5f5647"];
      px(c, palette[Math.min(6, Math.max(0, Math.floor(light + 0.65 + 2.6)))], x, y, 4, 4);
    }
  for (let i = 0; i < 25000; i++) {
    const x = between(45, 921),
      y = between(118, 524);
    px(c, pick(["#696452", "#77705a", "#46483d", "#383f39", "#5d5849", "#535347"]), x, y, between(1, 3));
  }
  for (let i = 0; i < 325; i++) {
    const x = between(55, 920),
      y = between(118, 526),
      w = between(2, 7);
    oval(c, "#333b37", x + 2, y + 2, w, 2);
    rock(c, x, y, w, w * 0.65, shale);
  }
  for (let i = 0; i < 78; i++) {
    const x = between(55, 910),
      y = between(120, 530),
      d = between(3, 10);
    line(c, "#383d37", x, y, x + d, y - 2);
    line(c, "#42443a", x + d, y - 2, x + d + 4, y - 5);
  }
  c.restore();
  // Visible lower lip where the mine floor meets undisturbed rock.
  for (let i = 0; i < rim.length; i++) {
    const a = rim[i],
      b = rim[(i + 1) % rim.length];
    if (b[0] >= a[0]) continue;
    shape(c, "#313633", [a, b, [b[0], b[1] + 4], [a[0], a[1] + 4]]);
    line(c, "#666250", ...a, ...b);
  }
}
function backWall(c: Context) {
  const layers = ["#484c4a", "#3e4544", "#3a4141", "#525653", "#454846"];
  const upper: Point[] = rim.map(([x, y]) => [x - 5, y - between(24, 44)]);
  for (let i = 0; i < rim.length; i++) {
    const a = rim[i],
      b = rim[(i + 1) % rim.length],
      u = upper[i],
      v = upper[(i + 1) % rim.length];
    if (b[0] <= a[0]) continue;
    shape(c, pick(layers), [a, b, v, u]);
    const mx = (a[0] + b[0]) / 2,
      my = (a[1] + b[1]) / 2;
    shape(c, "#333c3d", [a, [mx - 4, my - 12], u]);
    shape(c, "#454e4d", [u, [mx - 3, my - 9], v]);
    shape(c, "#303937", [[mx - 4, my - 12], b, [mx + 1, my - 4]]);
    line(c, "#6a7068", ...u, ...v, 2);
    for (let j = 0; j < 7; j++) {
      const f = between(0.1, 0.82),
        t = between(0.2, 0.8),
        x = a[0] + (b[0] - a[0]) * f - 2,
        y = a[1] + (b[1] - a[1]) * f - 28 * t;
      line(c, pick(["#5a615a", "#2e3534", "#525850"]), x, y, x + between(2, 6), y + between(-3, 1));
    }
    for (let j = 0; j < 4; j++) {
      const f = roll(),
        x = a[0] * (1 - f) + b[0] * f,
        y = a[1] * (1 - f) + b[1] * f;
      rock(c, x, y, between(2, 6), between(2, 4), shale);
    }
  }
}
function water(c: Context) {
  shape(
    c,
    "#283d40",
    lake.map(([x, y]) => [x - 2, y - 2]),
  );
  shape(c, "#244c52", lake);
  c.save();
  path(c, lake);
  c.clip();
  for (let i = 0; i < 630; i++) {
    const x = between(535, 696),
      y = between(427, 499);
    px(c, pick(["#215158", "#2d6264", "#356c6a", "#22494f", "#2a5b60"]), x, y, between(2, 13));
  }
  c.restore();
  for (let i = 0; i < lake.length; i++) {
    const a = lake[i],
      b = lake[(i + 1) % lake.length];
    line(c, b[0] < a[0] ? "#577572" : "#293e3e", ...a, ...b);
    if (i % 3 === 0) rock(c, a[0], a[1] + 1, 6, 4, wet);
  }
}
function rail(c: Context, points: Point[]) {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i],
      dx = b[0] - a[0],
      dy = b[1] - a[1],
      d = Math.hypot(dx, dy),
      ux = dx / d,
      uy = dy / d;
    const nx = -uy * 8,
      ny = ux * 6;
    for (let t = 0; t < d; t += 11) {
      const x = a[0] + ux * t,
        y = a[1] + uy * t;
      line(c, "#34362f", x - nx * 1.6 + 1, y - ny * 1.6 + 2, x + nx * 1.6 + 1, y + ny * 1.6 + 2, 4);
      line(
        c,
        pick(["#68543f", "#716048", "#5f503e"]),
        x - nx * 1.6,
        y - ny * 1.6,
        x + nx * 1.6,
        y + ny * 1.6,
        4,
      );
      line(c, "#8e7753", x - nx * 1.6, y - ny * 1.6, x - nx * 0.7, y - ny * 0.7);
    }
    for (const f of [-1, 1]) {
      line(c, "#303631", a[0] + nx * f, a[1] + ny * f + 1, b[0] + nx * f, b[1] + ny * f + 1, 3);
      line(c, "#94958a", a[0] + nx * f, a[1] + ny * f, b[0] + nx * f, b[1] + ny * f, 1);
    }
  }
}
function beam(c: Context, x: number, y: number, h: number) {
  shape(c, "#373029", [
    [x - 4, y],
    [x - 5, y - h],
    [x + 1, y - h - 2],
    [x + 4, y - h],
    [x + 4, y - 1],
    [x, y + 2],
  ]);
  px(c, "#745539", x - 3, y - h, 5, h);
  line(c, "#a98050", x - 3, y - h + 1, x - 3, y - 1);
  line(c, "#503c30", x + 1, y - h + 4, x, y - 4);
  px(c, "#3a3b33", x - 4, y - h + 7, 9, 3);
  px(c, "#777869", x - 3, y - h + 7, 3);
}
function frame(c: Context, x: number, y: number, w: number, h: number) {
  beam(c, x - w / 2, y + 4, h);
  beam(c, x + w / 2, y - 4, h);
  line(c, "#524133", x - w / 2 + 1, y - h + 15, x - w / 2 + 11, y - h + 1, 4);
  line(c, "#75583d", x + w / 2 - 2, y - h + 6, x + w / 2 - 11, y - h - 4, 4);
  line(c, "#40352a", x - w / 2 - 5, y - h + 3, x + w / 2 + 5, y - h - 6, 9);
  line(c, "#856642", x - w / 2 - 5, y - h + 1, x + w / 2 + 5, y - h - 8, 5);
  line(c, "#b49466", x - w / 2 - 5, y - h - 2, x + w / 2 + 5, y - h - 11);
  for (const n of [-1, 1]) px(c, "#393a32", x + n * (w / 2), y - h - n * 4, 2, 2);
}
function lantern(c: Context, x: number, y: number) {
  line(c, "#252b28", x, y - 8, x, y - 2, 2);
  px(c, "#332e23", x - 4, y - 4, 9, 11);
  px(c, "#955f2a", x - 3, y - 2, 7, 8);
  px(c, "#fec55d", x - 2, y - 1, 4, 5);
  px(c, "#ffeea0", x - 1, y, 2, 3);
  px(c, "#5e4d35", x, y - 2, 1, 7);
  px(c, "#8a8064", x - 4, y + 5, 9);
}
function vein(c: Context, x: number, y: number, metal: Metal) {
  const ore =
    metal === "copper"
      ? ["#693f34", "#ae6647", "#d9965d", "#f1b878"]
      : ["#465554", "#8bafaf", "#b4c8bd", "#d8e2c7"];
  const stones = metal === "copper" ? ["#493e38", "#68544a", "#594a42", "#8a6a55"] : shale;
  oval(c, "#383d35", x + 5, y + 1, 25, 7);
  for (let i = 0; i < 8; i++) {
    const xx = x + between(-17, 16),
      yy = y + between(-8, 1);
    rock(c, xx, yy, between(8, 14), between(6, 14), stones);
  }
  for (let i = 0; i < 32; i++) {
    const xx = x + between(-19, 18),
      yy = y - 6 + Math.sin((xx - x) * 0.25) * 3 + between(-5, 2);
    rock(c, xx, yy, between(2, 4), between(2, 5), ore);
  }
}
function wagon(c: Context, x: number, y: number) {
  oval(c, "#34392e", x + 3, y, 23, 6);
  for (const dx of [-13, 12]) {
    oval(c, "#2b302b", x + dx, y - 1, 5, 5);
    oval(c, "#73756a", x + dx, y - 2, 3, 3);
    px(c, "#b4b2a1", x + dx, y - 3);
  }
  shape(c, "#554334", [
    [x - 21, y - 20],
    [x + 8, y - 24],
    [x + 20, y - 16],
    [x + 15, y - 4],
    [x - 14, y - 1],
  ]);
  shape(c, "#795b40", [
    [x - 20, y - 17],
    [x + 5, y - 20],
    [x + 3, y - 6],
    [x - 13, y - 3],
  ]);
  shape(c, "#443e34", [
    [x + 5, y - 20],
    [x + 20, y - 16],
    [x + 15, y - 4],
    [x + 3, y - 6],
  ]);
  for (let i = 0; i < 7; i++)
    rock(c, x + between(-13, 10), y - 17 + between(-3, 2), between(4, 8), between(4, 7), shale);
  line(c, "#a0a295", x - 21, y - 19, x + 6, y - 22, 2);
  line(c, "#82897e", x + 6, y - 22, x + 20, y - 16, 2);
  for (const dx of [-9, 1]) line(c, "#464d47", x + dx, y - 17, x + dx + 2, y - 5, 3);
}
function forge(c: Context, x: number, y: number) {
  oval(c, "#383831", x + 1, y + 3, 36, 9);
  const fx = x + 13,
    fy = y - 10;
  rock(c, fx, fy, 22, 17, ["#48433a", "#70614c", "#554a3b", "#918067"]);
  oval(c, "#372e27", fx, fy - 12, 16, 6);
  oval(c, "#b7502a", fx, fy - 13, 13, 4);
  for (let i = 0; i < 12; i++) {
    const xx = fx + between(-11, 11),
      yy = fy - 13 + between(-2, 1),
      h = between(4, 16);
    shape(c, pick(["#e37836", "#d86130", "#ee9c47"]), [
      [xx - 2, yy],
      [xx + 1, yy - h],
      [xx + 3, yy - h * 0.5],
      [xx + 4, yy],
    ]);
    px(c, "#ffd678", xx, yy - 3, 3, 3);
  }
  const ax = x - 14,
    ay = y + 1;
  beam(c, ax, ay, 11);
  shape(c, "#545d59", [
    [ax - 16, ay - 18],
    [ax + 6, ay - 21],
    [ax + 15, ay - 16],
    [ax + 6, ay - 12],
    [ax + 3, ay - 7],
    [ax - 4, ay - 8],
    [ax - 6, ay - 12],
  ]);
  shape(c, "#a4aca0", [
    [ax - 17, ay - 18],
    [ax + 5, ay - 22],
    [ax + 15, ay - 17],
    [ax + 2, ay - 15],
  ]);
  line(c, "#c7cdbc", ax - 14, ay - 18, ax + 5, ay - 21);
  line(c, "#ab865c", x + 3, y + 1, x + 13, y + 6, 2);
  rock(c, x + 3, y + 1, 3, 3, shale);
}
function drawMineEntrance(c: Context, x: number, y: number) {
  c.save();
  c.translate(Math.round(x), Math.round(y));
  oval(c, "rgba(26,30,23,.32)", 4, 1, 33, 8);
  const stone = ["#494a41", "#77786a", "#5a6055", "#95917b"];
  for (const [xx, yy, w, h] of [
    [-21, -1, 14, 21],
    [14, -3, 19, 24],
    [0, -9, 24, 27],
    [-8, -18, 14, 21],
    [16, -15, 11, 14],
    [-29, 0, 8, 7],
    [28, -1, 9, 10],
  ])
    rock(c, xx, yy, w, h, stone);
  shape(c, "#242b27", [
    [-15, 0],
    [-15, -16],
    [-10, -24],
    [9, -26],
    [15, -21],
    [16, -2],
    [6, 2],
  ]);
  frame(c, 0, -1, 28, 21);
  for (const dx of [-7, 6]) line(c, "#85867b", dx, -2, dx - 4, 5);
  lantern(c, 18, -15);
  c.restore();
}
function paintMine(canvas: HTMLCanvasElement) {
  const c = context2D(canvas);
  seed = 0x5ca7a1;
  c.save();
  c.imageSmoothingEnabled = false;
  strata(c);
  floor(c);
  backWall(c);
  water(c);
  rail(c, tracks);
  rail(c, siding);
  frame(c, 162, 414, 53, 44);
  // A timber ramp to daylight at the western end of the rail.
  for (let i = 0; i < 5; i++)
    line(c, i % 2 ? "#8a7858" : "#665e49", 143 + i * 2, 411 + i * 4, 171 + i * 2, 407 + i * 4, 3);
  frame(c, 354, 308, 46, 29);
  frame(c, 531, 257, 50, 37);
  frame(c, 759, 200, 43, 32);
  wagon(c, 304, 371);
  wagon(c, 798, 208);
  wagon(c, 741, 420);
  vein(c, 390, 350, "copper");
  vein(c, 698, 225, "iron");
  forge(c, 660, 408);
  // A stack of logs and a wood-handled pick in the workshop.
  for (const [xx, yy] of [
    [591, 388],
    [592, 392],
    [589, 385],
  ]) {
    line(c, "#41362a", xx - 12, yy - 4, xx + 9, yy + 3, 5);
    line(c, "#886d4b", xx - 12, yy - 5, xx + 9, yy + 2, 3);
    oval(c, "#ab865c", xx + 10, yy + 3, 3, 2);
  }
  line(c, "#ae8050", 601, 379, 606, 364, 2);
  line(c, "#b1b8ab", 600, 365, 610, 363, 2);
  for (const [x, y] of lamps) lantern(c, x, y);
  c.restore();
}
function drawMineLighting(c: Context, time: number) {
  c.save();
  for (const [x, y] of lamps) {
    const flicker = 1 + Math.sin(time * 5.2 + x) * 0.06 + Math.cos(time * 2.7 + y) * 0.04;
    const radius = 43 * flicker;
    const halo = c.createRadialGradient(x, y, 0, x, y, radius);
    halo.addColorStop(0, "rgba(255,179,73,.27)");
    halo.addColorStop(0.24, "rgba(225,139,56,.11)");
    halo.addColorStop(1, "rgba(240,149,47,0)");
    c.fillStyle = halo;
    c.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  for (let i = 0; i < 10; i++) {
    const t = (time * (0.34 + i * 0.007) + i * 0.371) % 1;
    const x = 674 + ((i % 5) - 2) * 2 + Math.sin(t * 7 + i) * 3 * t,
      y = 381 - t * (10 + i * 2);
    c.globalAlpha = 1 - t;
    px(c, i % 2 ? "#ffcd70" : "#ed8c46", x, y, 1, t < 0.5 ? 2 : 1);
  }
  c.globalAlpha = 1;
  for (let i = 0; i < 12; i++) {
    const x = 567 + ((19 * i) % 94) + Math.sin(time * 0.7 + i) * 3,
      y = 451 + ((5 * i) % 22);
    px(c, "rgba(145,219,210," + (0.18 + 0.13 * Math.cos(time * 1.6 + i)) + ")", x, y, 2 + (i % 8));
  }
  c.restore();
}
export const mineArt = {
  background(c: Context, floorSeed: number) {
    seed = floorSeed;
    strata(c);
  },
  stone(c: Context, x: number, y: number) {
    rock(c, x, y, between(5, 14), between(4, 10), shale);
  },
  rail,
  wagon,
  vein,
  lantern,
  frame,
};
export { paintMine, mineWalkable, drawMineLighting, drawMineEntrance };

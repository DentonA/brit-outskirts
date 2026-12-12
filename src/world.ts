import { context2D, type Context, type Point } from "./canvas.ts";
interface Tree {
  x: number;
  y: number;
  s: number;
  kind: string;
  salt: number;
}
/* Painted in map coordinates, using deterministic textures and small pixel sprites. */

const width = 960,
  height = 580;
const roads: { w: number; p: Point[] }[] = [
  {
    w: 49,
    p: [
      [518, 610],
      [519, 545],
      [477, 500],
      [490, 455],
      [549, 415],
      [620, 384],
      [670, 346],
      [684, 304],
      [672, 258],
      [670, 207],
      [671, 154],
      [674, 87],
      [692, -10],
    ],
  },
  {
    w: 34,
    p: [
      [86, 424],
      [193, 402],
      [267, 379],
      [333, 360],
      [393, 339],
      [462, 352],
      [526, 369],
      [609, 373],
      [666, 350],
      [713, 321],
      [768, 297],
      [847, 310],
      [895, 323],
      [978, 307],
    ],
  },
  {
    w: 20,
    p: [
      [213, 301],
      [229, 323],
      [256, 342],
      [291, 354],
      [325, 354],
      [365, 329],
      [342, 298],
      [324, 281],
    ],
  },
];
const forest: Tree[] = [];
let ctx: Context,
  seed = 120301;
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
}
const range = (a: number, b: number) => a + random() * (b - a);
const pick = <T>(arr: T[]) => arr[Math.floor(random() * arr.length)];
const pt = (c: string, x: number, y: number, w = 1, h = 1) => {
  ctx.fillStyle = c;
  ctx.fillRect(Math.floor(x), Math.floor(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
};
function poly(c: string, p: number[][]) {
  ctx.fillStyle = c;
  ctx.beginPath();
  ctx.moveTo(Math.round(p[0][0]), Math.round(p[0][1]));
  for (let i = 1; i < p.length; i++) ctx.lineTo(Math.round(p[i][0]), Math.round(p[i][1]));
  ctx.closePath();
  ctx.fill();
}
function line(c: string, x: number, y: number, xx: number, yy: number, n = 1) {
  ctx.strokeStyle = c;
  ctx.lineWidth = n;
  ctx.beginPath();
  ctx.moveTo(Math.round(x) + 0.5, Math.round(y) + 0.5);
  ctx.lineTo(Math.round(xx) + 0.5, Math.round(yy) + 0.5);
  ctx.stroke();
}
function oval(c: string | CanvasGradient, x: number, y: number, rx: number, ry: number) {
  ctx.fillStyle = c;
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
  ctx.fill();
}
const bank = (y: number) =>
  88 + 39 * Math.sin(y * 0.014 + 0.5) + 22 * Math.cos(y * 0.024) - 13 * Math.sin(y * 0.005);
function offsetNoise(x: number, y: number) {
  return Math.sin(x * 0.033 + y * 0.023) * 2.1 + Math.cos(y * 0.051 - x * 0.022) * 2.7;
}
function nearestRoad(x: number, y: number) {
  let best = Infinity;
  for (const r of roads)
    for (let j = 1; j < r.p.length; j++) {
      const a = r.p[j - 1],
        b = r.p[j],
        dx = b[0] - a[0],
        dy = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)));
      best = Math.min(best, Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy) / r.w);
    }
  return best;
}
function water() {
  for (let y = 0; y < height; y += 2) {
    const bound = bank(y) + Math.sin(y * 0.32) * 1.3;
    pt("#243e40", 0, y, bound, 2);
    pt("#3b524b", bound - 7, y, 9, 2);
    pt("#73725a", bound + 1, y, 4, 2);
    pt("#656b49", bound + 5, y, 7, 2);
  }
  for (let i = 0; i < 3800; i++) {
    const y = range(0, height),
      x = range(-8, bank(y) - 2);
    pt(pick(["#254648", "#2b4d4c", "#345453", "#36534c", "#45615a", "#213b40"]), x, y, range(1, 12), 1);
  }
  for (let i = 0; i < 470; i++) {
    const y = range(0, height),
      x = bank(y) + range(-5, 12);
    if (random() < 0.66) {
      line("#4a6047", x, y, x + range(-4, 1), y - range(3, 10));
      pt("#92945c", x - 2, y - 6);
    } else oval(pick(["#7d795e", "#5a604c", "#a19a77"]), x, y, range(1, 4), range(1, 2));
  }
}
function terrain() {
  ctx.fillStyle = "#565e42";
  ctx.fillRect(0, 0, width, height);
  // Mottled grass changes hue in broad patches, then resolves into tiny tufts.
  for (let y = 0; y < height; y += 3)
    for (let x = 0; x < width; x += 3) {
      const n =
        (Math.sin(x * 0.024 + Math.sin(y * 0.019) * 2) +
          Math.sin(y * 0.023 + x * 0.009) +
          Math.cos(x * 0.054 - y * 0.034)) *
          0.31 +
        range(-0.55, 0.55);
      const colors = ["#49553e", "#505a40", "#555e40", "#586143", "#5e6545", "#626744", "#666945", "#696b48"];
      pt(colors[Math.min(7, Math.max(0, Math.floor((n + 1.5) * 2.58)))], x, y, 3, 3);
    }
  // Draw overlapping road strokes as one shape so forks meet naturally.
  for (const [color, factor] of [
    ["#606244", 1.15],
    ["#747151", 1.04],
    ["#8a8061", 0.91],
    ["#94886a", 0.7],
  ] as const) {
    ctx.strokeStyle = color;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const r of roads) {
      ctx.lineWidth = r.w * 2 * factor;
      ctx.beginPath();
      ctx.moveTo(...r.p[0]);
      for (let i = 1; i < r.p.length - 1; i++) {
        const a = r.p[i],
          b = r.p[i + 1];
        ctx.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      }
      ctx.lineTo(...r.p[r.p.length - 1]);
      ctx.stroke();
    }
  }
  ctx.lineCap = "butt";
  for (let i = 0; i < 28500; i++) {
    const x = range(0, width),
      y = range(0, height),
      r = nearestRoad(x, y) + offsetNoise(x, y) * 0.025;
    if (r < 0.98) {
      pt(pick(["#877e60", "#a0936e", "#746f53", "#81795b", "#98906c", "#a39778"]), x, y, range(1, 4), 1);
      if (random() < 0.07) {
        pt("#78765b", x + 1, y + 1, range(2, 5));
        pt("#b3aa86", x, y, range(2, 4));
      }
    } else {
      const c = pick([
        "#718052",
        "#495a39",
        "#7c8252",
        "#47523d",
        "#737648",
        "#7f8054",
        "#555b3e",
        "#596947",
      ]);
      pt(c, x, y, range(1, 3));
      if (random() < 0.36) {
        line(c, x, y, x - 2, y - 3);
        line(c, x + 1, y, x + 2, y - range(2, 5));
      }
      if (random() < 0.017) {
        pt(pick(["#beaf79", "#aba1a4", "#aa9561", "#c4bea0"]), x, y - 3, 2, 1);
      }
    }
  }
  water();
}
function block(
  x: number,
  y: number,
  z: number,
  a: number,
  b: number,
  h: number,
  top: string,
  west: string,
  east: string,
) {
  const p0 = [x, y - z],
    p1 = [x + a, y - z + a * 0.45],
    p2 = [x + a - b, y - z + (a + b) * 0.45],
    p3 = [x - b, y - z + b * 0.45];
  const up = (p: number[]) => [p[0], p[1] - h];
  poly(west, [up(p3), up(p2), p2, p3]);
  poly(east, [up(p2), up(p1), p1, p2]);
  poly(top, [up(p0), up(p1), up(p2), up(p3)]);
}
function rock(x: number, y: number, s: number) {
  oval("#3e4536", x + s * 0.2, y, s * 1.1, s * 0.37);
  poly("#737668", [
    [x - s, y - 1],
    [x - s * 0.65, y - s * 0.56],
    [x - s * 0.13, y - s * 0.85],
    [x + s * 0.55, y - s * 0.68],
    [x + s, y - s * 0.19],
    [x + s * 0.59, y + s * 0.12],
    [x - s * 0.3, y + s * 0.2],
  ]);
  poly("#929284", [
    [x - s * 0.83, y - s * 0.2],
    [x - s * 0.6, y - s * 0.54],
    [x - s * 0.14, y - s * 0.79],
    [x + s * 0.42, y - s * 0.64],
    [x + s * 0.13, y - s * 0.4],
    [x - s * 0.31, y - s * 0.4],
  ]);
  poly("#535d53", [
    [x + s * 0.12, y - s * 0.39],
    [x + s * 0.55, y - s * 0.62],
    [x + s, y - s * 0.19],
    [x + s * 0.59, y + s * 0.12],
    [x + s * 0.16, y],
  ]);
  line("#777c6b", x - s * 0.1, y - s * 0.37, x + s * 0.1, y - s * 0.21);
}
function post(x: number, y: number, h = 16) {
  oval("#4a4b35", x + 2, y + 1, 5, 2);
  poly("#594431", [
    [x - 3, y],
    [x - 3, y - h],
    [x + 2, y - h + 1],
    [x + 2, y + 1],
  ]);
  poly("#45392d", [
    [x + 2, y + 1],
    [x + 2, y - h + 1],
    [x + 4, y - h],
    [x + 4, y],
  ]);
  poly("#9c8861", [
    [x - 3, y - h],
    [x, y - h - 2],
    [x + 4, y - h],
    [x + 1, y - h + 2],
  ]);
  line("#8d7954", x - 2, y - h + 2, x - 2, y - 2);
}
function fence(x: number, y: number, X: number, Y: number, count: number) {
  for (let i = 0; i < count; i++) {
    const a = i / count,
      b = (i + 1) / count,
      ax = x + (X - x) * a,
      ay = y + (Y - y) * a,
      bx = x + (X - x) * b,
      by = y + (Y - y) * b;
    for (const h of [6, 12]) {
      line("#332f25", ax, ay - h + 1, bx, by - h + 1, 4);
      line("#8d7b55", ax, ay - h - 1, bx, by - h - 1, 2);
    }
    post(ax, ay);
  }
  post(X, Y);
}
function plane(a: number[], b: number[], d: number[], u: number, v: number): Point {
  return [a[0] + (b[0] - a[0]) * u + (d[0] - a[0]) * v, a[1] + (b[1] - a[1]) * u + (d[1] - a[1]) * v];
}
function face(
  a: number[],
  b: number[],
  d: number[],
  u: number,
  v: number,
  U: number,
  V: number,
  col: string,
) {
  poly(col, [plane(a, b, d, u, v), plane(a, b, d, U, v), plane(a, b, d, U, V), plane(a, b, d, u, V)]);
}
function stoneWall(a: number[], b: number[], d: number[], n: number, h: number, front = true) {
  const tones = front
    ? ["#74746b", "#858378", "#77796e", "#8b877a", "#6e7269", "#818175"]
    : ["#555e58", "#667069", "#60685e", "#72776a", "#565e57"];
  face(a, b, d, 0, 0, 1, 1, "#424b46");
  for (let j = 0; j < h; j++)
    for (let k = -1; k < n; k++) {
      const u = Math.max(0, (k + (j % 2) * 0.5) / n),
        U = Math.min(1, (k + 1 + (j % 2) * 0.5) / n);
      if (U <= u) continue;
      face(a, b, d, u + 0.003, j / h + 0.015, U - 0.003, (j + 1) / h - 0.008, pick(tones));
      const p = plane(a, b, d, u + 0.008, (j + 1) / h - 0.017),
        q = plane(a, b, d, U - 0.008, (j + 1) / h - 0.017);
      line(front ? "#949387" : "#778175", ...p, ...q);
      for (let f = 0; f < 3; f++) {
        const xy = plane(a, b, d, range(u, U), range(j / h, (j + 1) / h));
        pt(pick(tones), ...xy, range(1, 4), 1);
      }
    }
}
function lamp(x: number, y: number) {
  const glow = ctx.createRadialGradient(x, y, 1, x, y, 22);
  glow.addColorStop(0, "rgba(255,195,91,.36)");
  glow.addColorStop(1, "rgba(255,178,55,0)");
  oval(glow, x, y, 22, 22);
  pt("#382e21", x - 4, y - 8, 8, 2);
  pt("#5f4b29", x - 5, y - 6, 10, 12);
  pt("#e8a546", x - 3, y - 5, 6, 9);
  pt("#ffe5a0", x - 2, y - 4, 2, 6);
  pt("#66512e", x, y - 5, 1, 10);
  pt("#3b3426", x - 4, y + 5, 8, 2);
  pt("#867451", x - 1, y - 10, 2, 2);
}
function millHouse() {
  const L = [207, 260],
    B = [318, 207],
    R = [417, 255],
    F = [306, 308];
  poly("#424733", [
    [201, 261],
    [317, 205],
    [426, 255],
    [426, 268],
    [315, 322],
    [198, 267],
  ]);
  block(318, 206, 0, 102, 112, 5, "#8e8872", "#706c54", "#575c4c");
  // Laid wooden planks with irregular worn grain.
  const plankColors = ["#9c8565", "#a18d6a", "#968161", "#ab9570", "#9c8966", "#9b8161"];
  for (let i = 0; i < 14; i++) {
    face(B, R, L, 0, i / 14, 1, (i + 1) / 14 - 0.009, pick(plankColors));
    for (let f = 0; f < 7; f++) {
      let u = range(0, 0.94),
        v = range(i / 14, (i + 0.8) / 14),
        p = plane(B, R, L, u, v),
        q = plane(B, R, L, Math.min(1, u + range(0.025, 0.11)), v);
      line(pick(["#b2a07b", "#8b785a", "#a08d69"]), ...p, ...q);
    }
  }
  const wall = (a: number[], b: number[], light: boolean) => {
    const d = [a[0], a[1] - 57],
      end = [b[0], b[1] - 57];
    face(a, b, d, 0, 0, 1, 1, light ? "#baac89" : "#9d967c");
    for (let i = 0; i < 440; i++) {
      const p = plane(a, b, d, random(), random());
      pt(
        pick(light ? ["#afa382", "#c6b993", "#b8a680"] : ["#948c71", "#a79e80", "#a1987a"]),
        ...p,
        range(1, 3),
        1,
      );
    }
    stoneWall(a, b, [a[0], a[1] - 10], 9, 2, light);
    for (let i = 0; i <= 4; i++) {
      const p = plane(a, b, d, i / 4, 0.14),
        q = plane(a, b, d, i / 4, 1);
      line("#45382e", ...p, ...q, 5);
      line("#8b7250", p[0] - 1, p[1], q[0] - 1, q[1], 1);
    }
    for (const v of [0.18, 0.64, 0.98]) {
      const p = plane(a, b, d, 0, v),
        q = plane(a, b, d, 1, v);
      line("#514332", ...p, ...q, 4);
      line("#85724f", p[0], p[1] - 1, q[0], q[1] - 1, 1);
    }
    for (const [u, U] of [
      [0.01, 0.24],
      [0.76, 0.99],
    ]) {
      const p = plane(a, b, d, u, 0.2),
        q = plane(a, b, d, U, 0.62);
      line("#66543b", ...p, ...q, 3);
    }
    face(a, b, d, 0.34, 0.39, 0.68, 0.86, "#5b4b37");
    face(a, b, d, 0.37, 0.43, 0.65, 0.82, "#e1ab60");
    face(a, b, d, 0.38, 0.45, 0.47, 0.77, "#f3d48b");
    face(a, b, d, 0.5, 0.46, 0.64, 0.77, "#cc9855");
    face(a, b, d, 0.49, 0.42, 0.52, 0.84, "#63523b");
    face(a, b, d, 0.36, 0.61, 0.66, 0.65, "#645439");
    line("#443a2b", d[0] - 3, d[1] - 1, end[0] + 2, end[1] - 1, 6);
    line("#9a9174", d[0] - 4, d[1] - 3, end[0] + 2, end[1] - 3, 2);
  };
  wall(L, B, true);
  wall(B, R, false);
  // A surviving strip of slate at the rear edge makes the cutaway legible.
  const ra = [201, 202],
    rb = [317, 147],
    rd = [204, 190];
  for (let row = 0; row < 3; row++)
    for (let i = -1; i < 17; i++) {
      const u = Math.max(0, (i + (row % 2) * 0.5) / 17),
        U = Math.min(1, (i + 1 + (row % 2) * 0.5) / 17);
      if (U > u)
        face(
          ra,
          rb,
          rd,
          u,
          row / 3,
          U - 0.003,
          (row + 1) / 3,
          pick(["#5f6a63", "#6e7570", "#697468", "#4c5c58", "#80847a"]),
        );
    }
  // Chimney, hearth and stacked firewood.
  stoneWall([235, 194], [248, 200], [235, 157], 2, 5, true);
  stoneWall([248, 200], [263, 193], [248, 163], 2, 5, false);
  block(249, 183, 28, 15, 16, 5, "#959282", "#7c7c6d", "#626b60");
  block(234, 246, 0, 19, 10, 5, "#98917b", "#776e57", "#696854");
  for (let f = 0; f < 7; f++) {
    const x = range(222, 239),
      y = range(245, 251);
    line("#645139", x, y, x + 7, y - 3, 3);
    pt("#b49260", x, y, 2, 2);
  }
  lamp(391, 221);
  // Two short sill segments leave actual entrances open at both front faces.
  block(207, 259, 0, 15, 3, 9, "#a29779", "#6c614c", "#5a5544");
  block(290, 299, 0, 17, 3, 8, "#a29779", "#6c614c", "#5a5544");
  block(416, 253, 0, 2, 19, 9, "#a29779", "#6c614c", "#5a5544");
  const rugA = [338, 260],
    rugB = [364, 272],
    rugD = [309, 274];
  face(rugA, rugB, rugD, 0, 0, 1, 1, "#655544");
  face(rugA, rugB, rugD, 0.05, 0.06, 0.95, 0.94, "#986d52");
  face(rugA, rugB, rugD, 0.11, 0.14, 0.89, 0.86, "#6a6654");
  face(rugA, rugB, rugD, 0.23, 0.26, 0.77, 0.74, "#9b7958");
  for (let i = 0; i < 8; i++) {
    const p = plane(rugA, rugB, rugD, i / 8, 1),
      q: Point = [p[0] - 3, p[1] + 1];
    line("#baab80", ...p, ...q);
  }
  void F;
}
function tower(x: number, y: number, s: number) {
  const p = [x, y],
    a = [x - s, y - s * 0.45],
    b = [x + s, y - s * 0.45],
    h = s * 1.8;
  oval("#474c3a", x + 12, y + 5, s + 12, s * 0.45);
  stoneWall(a, p, [a[0], a[1] - h], 4, 8, true);
  stoneWall(p, b, [p[0], p[1] - h], 4, 8, false);
  block(x, y - s * 0.9, h - 2, s + 2, s + 2, 6, "#95998a", "#848677", "#606c63");
  for (let i = 0; i < 3; i++) {
    block(
      x - s + (i * s) / 3,
      y - s * 0.44 + i * s * 0.15,
      h + 3,
      s * 0.18,
      s * 0.13,
      9,
      "#a5a69a",
      "#818377",
      "#646c61",
    );
  }
  for (let i = 0; i < 3; i++) {
    block(x + (i * s) / 3, y - i * s * 0.15, h + 3, s * 0.13, s * 0.18, 9, "#9a9f91", "#7c8073", "#687065");
  }
  // Dark slit, bevel and red banner fastened to outer face.
  const xx = x - s * 0.48,
    yy = y - s * 0.23 - h * 0.56;
  line("#adb09b", xx - 1, yy - 5, xx - 1, yy + 9, 3);
  line("#394841", xx, yy - 5, xx, yy + 10, 3);
  const bx = x + s * 0.58,
    by = y - s * 0.28 - h * 0.62;
  poly("#5a3934", [
    [bx - 5, by],
    [bx + 5, by - 4],
    [bx + 5, by + 16],
    [bx, by + 22],
    [bx - 5, by + 18],
  ]);
  line("#a06c4c", bx - 4, by, bx + 4, by - 3, 1);
  pt("#c6a266", bx - 1, by + 5, 2, 5);
}
function gate() {
  stoneWall([471, 88], [606, 150], [471, 47], 16, 6, true);
  for (let i = 0; i < 12; i++) {
    const x = 471 + i * 11,
      y = 88 + i * 5;
    block(x, y - 3, 40, 7, 3, 6, "#a1a292", "#828579", "#5c685f");
  }
  stoneWall([728, 145], [968, 35], [728, 103], 26, 6, false);
  for (let i = 0; i < 22; i++) {
    const x = 728 + 11 * i,
      y = 145 - 5 * i;
    block(x, y - 2, 41, 4, 7, 6, "#959b8e", "#778174", "#606c61");
  }
  tower(614, 170, 31);
  tower(726, 155, 27);
  // An open gate: lintel, raised portcullis and a view of the road beyond it.
  const pl = [
    [638, 130],
    [701, 120],
    [701, 98],
    [638, 108],
  ];
  poly("#747b70", pl);
  for (let i = 0; i < 8; i++) {
    line("#4b5750", 642 + i * 8, 111 - i * 1.24, 642 + i * 8, 131 - i * 1.24, 1);
  }
  line("#a4a696", 638, 108, 701, 98, 3);
  line("#494f44", 638, 131, 701, 121, 3);
  for (let i = 0; i < 11; i++) {
    const x = 640 + i * 5.7,
      y = 130 - i * 0.92;
    poly("#4a4031", [
      [x - 1, y],
      [x + 2, y],
      [x + 1, y + 9],
    ]);
  }
  lamp(636, 147);
  lamp(704, 136);
}
function barrel(x: number, y: number, s = 1) {
  oval("#4b4834", x + 1, y, 10 * s, 4 * s);
  poly("#795c3f", [
    [x - 7 * s, y - 15 * s],
    [x - 9 * s, y - 8 * s],
    [x - 7 * s, y],
    [x, y + 2 * s],
    [x + 7 * s, y],
    [x + 9 * s, y - 8 * s],
    [x + 7 * s, y - 15 * s],
  ]);
  for (let i = -5; i < 7; i += 3) line("#a48654", x + i * s, y - 14 * s, x + i * s, y - 2 * s);
  oval("#655135", x, y - 15 * s, 7 * s, 3 * s);
  oval("#a58c61", x, y - 16 * s, 6 * s, 2 * s);
  for (const h of [4, 11]) {
    line("#444b42", x - 7 * s, y - h * s, x + 1 * s, y - (h - 1) * s, 2);
    line("#42473c", x + 1 * s, y - (h - 1) * s, x + 7 * s, y - h * s, 2);
  }
}
function shop() {
  const A = [730, 220],
    B = [794, 249],
    D = [718, 226];
  oval("#454735", 770, 259, 57, 15);
  for (const [x, y] of [
    [733, 236],
    [800, 266],
    [718, 244],
    [785, 274],
  ])
    post(x, y, 51);
  // Luminous, faded red-and-flax awning over the merchant's counter.
  for (let i = 0; i < 10; i++) {
    const a = [A[0], A[1] - 40],
      b = [B[0], B[1] - 40],
      d = [D[0] - 11, D[1] - 21];
    face(a, b, d, i / 10, 0, (i + 1) / 10, 1, i % 2 ? "#a29a79" : "#965e48");
    const p = plane(a, b, d, i / 10, 1),
      q = plane(a, b, d, (i + 1) / 10, 1);
    poly(i % 2 ? "#ccc19a" : "#ab7154", [
      p,
      q,
      [q[0], q[1] + 5],
      [(p[0] + q[0]) * 0.5, (p[1] + q[1]) * 0.5 + 7],
      [p[0], p[1] + 5],
    ]);
    const p2 = plane(a, b, d, i / 10, 0);
    line(i % 2 ? "#b4a882" : "#a66c51", ...p, ...p2);
  }
  block(741, 235, 0, 46, 16, 13, "#ac9067", "#786342", "#574a36");
  block(741, 235, 13, 47, 17, 2, "#b39971", "#877555", "#705940");
  for (let i = 0; i < 3; i++) {
    const x = 738 + i * 8,
      y = 229 + i * 3;
    pt("#624b37", x, y, 7, 3);
    pt("#c29d6e", x, y - 1, 6);
  }
  barrel(803, 258, 0.85);
  barrel(816, 251, 1);
  const x = 839,
    y = 284;
  for (const v of [
    [-17, -2],
    [18, 1],
    [-3, 9],
    [7, -9],
  ])
    post(x + v[0], y + v[1], 10);
  block(x, y - 15, 6, 26, 17, 4, "#ad9870", "#816847", "#675436");
  poly("#946840", [
    [x - 8, y - 18],
    [x, y - 21],
    [x + 10, y - 16],
    [x + 8, y - 12],
    [x + 2, y - 11],
    [x - 1, y - 14],
    [x - 7, y - 14],
  ]);
  pt("#baa782", x + 9, y - 14, 4, 4);
  pt("#736143", x + 8, y - 15, 6);
  line("#cfccb3", x + 3, y - 10, x + 12, y - 7);
  line("#776c57", x + 7, y - 7, x + 12, y - 10);
  lamp(719, 231);
}
function forestPlan() {
  if (forest.length) return;
  const add = (x: number, y: number, s: number, kind: string) =>
    forest.push({ x, y, s, kind, salt: Math.floor(random() * 4e9) });
  const clusters = [
    [23, 104, 75, 78, 20],
    [204, 55, 157, 48, 36],
    [384, 43, 78, 48, 20],
    [491, 178, 61, 72, 17],
    [891, 164, 92, 42, 18],
    [951, 420, 53, 132, 27],
    [124, 542, 115, 41, 21],
    [296, 528, 84, 38, 12],
    [700, 554, 87, 55, 22],
  ];
  for (const [x, y, rx, ry, n] of clusters)
    for (let i = 0; i < n; i++) {
      const a = range(0, Math.PI * 2),
        r = Math.sqrt(random());
      const X = x + rx * Math.cos(a) * r,
        Y = y + ry * Math.sin(a) * r;
      if (X < bank(Y) + 10 || nearestRoad(X, Y) < 1.17 || (Y > 148 && Y < 321 && X > 192 && X < 433))
        continue;
      add(X, Y, range(0.57, 1.05), random() < 0.58 ? "pine" : random() < 0.65 ? "oak" : "birch");
    }
  for (const [x, y, s, k] of [
    [169, 222, 0.95, "birch"],
    [185, 224, 0.81, "birch"],
    [443, 252, 0.85, "oak"],
    [454, 237, 0.71, "birch"],
    [544, 257, 0.92, "pine"],
    [562, 247, 0.71, "pine"],
    [869, 221, 0.79, "oak"],
    [851, 207, 0.69, "birch"],
    [169, 473, 0.94, "oak"],
    [372, 453, 0.86, "birch"],
    [389, 460, 0.72, "birch"],
    [772, 452, 0.99, "oak"],
    [800, 460, 0.81, "pine"],
    [748, 453, 0.68, "birch"],
  ] as const)
    add(x, y, s, k);
  forest.sort((a, b) => a.y - b.y);
}
function leaf(c: string, x: number, y: number, rx: number, ry: number) {
  const pts = [];
  for (let i = 0; i < 11; i++) {
    const angle = (i / 11) * Math.PI * 2,
      r = range(0.8, 1.09);
    pts.push([x + Math.cos(angle) * rx * r, y + Math.sin(angle) * ry * r]);
  }
  poly(c, pts);
}
function tree(t: Tree) {
  const keep = seed;
  seed = t.salt;
  const { x, y, s, kind } = t;
  const trunk = kind === "birch" ? "#bab6a0" : "#665743";
  poly("#423c2d", [
    [x - 5 * s, y],
    [x - 3 * s, y - 27 * s],
    [x + 2 * s, y - 42 * s],
    [x + 5 * s, y - 28 * s],
    [x + 3 * s, y],
    [x + 8 * s, y + 1],
    [x + 2 * s, y + 3],
  ]);
  line(trunk, x - 1 * s, y, x + 1 * s, y - 42 * s, 3 * s);
  if (kind === "pine") {
    for (let lvl = 0; lvl < 6; lvl++) {
      const w = (22.5 - lvl * 2.9) * s,
        yy = y - (14 + lvl * 8.6) * s;
      const pts = [[x, yy - (24 - lvl * 0.6) * s]];
      for (let i = 0; i <= 12; i++) {
        const xx = -1 + (2 * i) / 12;
        pts.push([x + w * xx, yy + Math.sqrt(1 - xx * xx) * 6 * s - (i % 2 ? 0 : range(2, 5) * s)]);
      }
      poly(["#324339", "#35483b", "#394b3c", "#3e5040", "#425541", "#465842"][lvl], pts);
      for (let n = 0; n < 40 - lvl * 4; n++) {
        const xx = range(-1, 0.8),
          yg = range(-1, 1);
        const ax = x + xx * w,
          ay = yy - (1 - Math.abs(xx)) * s * 4 + yg * (1 - Math.abs(xx)) * s * 8;
        pt(
          pick(xx > 0 ? ["#394c3e", "#435340", "#455441"] : ["#536447", "#52634b", "#63704e", "#465b42"]),
          ax,
          ay,
          range(1, 4) * s,
          1,
        );
      }
      line("#657254", x - w * 0.72, yy - 3 * s, x - w * 0.4, yy - 8 * s, 1);
    }
  } else {
    if (kind === "birch") {
      for (let i = 0; i < 8; i++) {
        const yy = y - i * 4 * s;
        line("#524f3e", x - 2 * s, yy, x + s, yy - 1, 1);
      }
    }
    for (const d of [-1, 1]) {
      line(trunk, x, y - 19 * s, x + d * 12 * s, y - 41 * s, 2 * s);
      line("#756747", x + d * 9 * s, y - 35 * s, x + d * 20 * s, y - 45 * s, 1);
    }
    const pal =
      kind === "birch"
        ? ["#696e41", "#80804c", "#939054", "#a39b62", "#797846", "#b0a96c"]
        : ["#515739", "#62633d", "#747345", "#8a8050", "#696941", "#9a8b55"];
    const clumps =
      kind === "birch"
        ? [
            [-7, -31, 10, 7],
            [8, -35, 12, 8],
            [-11, -42, 14, 9],
            [7, -45, 15, 10],
            [-5, -53, 13, 9],
            [4, -61, 9, 7],
          ]
        : [
            [-14, -35, 14, 12],
            [7, -34, 19, 14],
            [19, -43, 12, 11],
            [-20, -44, 14, 12],
            [2, -43, 18, 14],
            [-9, -53, 18, 12],
            [8, -54, 16, 12],
            [-4, -61, 13, 11],
          ];
    for (let j = 0; j < clumps.length; j++) {
      const [dx, dy, w, h] = clumps[j],
        X = x + dx * s,
        Y = y + dy * s;
      leaf("#414936", X + 1 * s, Y + 2 * s, w * s, h * s);
      leaf(pal[j % 3], X, Y, w * s, h * s);
      leaf(pal[((j + 1) % 3) + 1], X - w * 0.21 * s, Y - h * 0.22 * s, w * 0.68 * s, h * 0.59 * s);
      for (let a = 0; a < 39; a++) {
        const am = range(0, 2 * Math.PI),
          rad = Math.sqrt(random()),
          xx = Math.cos(am) * w * rad,
          yy = Math.sin(am) * h * rad;
        pt(
          pal[Math.floor(range(0, yy > 1 ? 4 : 6))],
          X + xx * s,
          Y + yy * s,
          range(1, 3) * s,
          range(1, 2) * s,
        );
      }
    }
  }
  seed = keep;
}
function treeShadow(t: Tree) {
  const { x, y, s } = t;
  oval("rgba(31,39,30,.20)", x + 12 * s, y + 2 * s, 24 * s, 8 * s);
  oval("rgba(31,38,27,.17)", x + 5 * s, y, 15 * s, 5 * s);
}
function well(x: number, y: number) {
  oval("#494d38", x + 5, y + 2, 23, 8);
  oval("#74776a", x, y - 1, 16, 8);
  pt("#74776a", x - 16, y - 10, 32, 8);
  oval("#a09c83", x, y - 10, 17, 7);
  oval("#414940", x, y - 10, 12, 4);
  oval("#3e5551", x, y - 9, 9, 2);
  for (let i = -12; i <= 12; i += 8) {
    line("#565e51", x + i, y - 5, x + i, y - 2);
    pt("#9a997e", x + i + 1, y - 4, 4);
  }
  post(x - 13, y - 8, 20);
  post(x + 12, y - 8, 20);
  line("#736449", x - 14, y - 28, x + 14, y - 28, 4);
  line("#b0a179", x, y - 26, x, y - 12);
  poly("#7e7964", [
    [x - 22, y - 29],
    [x - 5, y - 39],
    [x + 19, y - 32],
    [x + 4, y - 22],
  ]);
  poly("#5f685b", [
    [x - 5, y - 39],
    [x + 6, y - 41],
    [x + 23, y - 31],
    [x + 19, y - 32],
  ]);
  line("#a49c7a", x - 21, y - 29, x + 3, y - 22, 2);
}
function footBridge() {
  const y = 425,
    x = bank(y);
  for (let i = -6; i < 7; i++) {
    const X = x + i * 7;
    poly(pick(["#8e805e", "#a18e66", "#857754", "#978866"]), [
      [X - 3, y + 1 - i * 1.1],
      [X + 3, y - i * 1.1],
      [X + 3, y + 14 - i * 1.1],
      [X - 3, y + 15 - i * 1.1],
    ]);
  }
  for (const l of [0, 14]) {
    line("#5c533c", x - 43, y + 7 + l - 11, x + 45, y - 7 + l - 11, 3);
    for (let n = -1; n <= 1; n++) post(x + n * 43, y - n * 7 + l, 13);
  }
}
function lampPost(x: number, y: number) {
  post(x, y, 39);
  line("#544933", x - 2, y - 35, x + 11, y - 40, 4);
  line("#a48a56", x - 2, y - 37, x + 11, y - 42);
  line("#554b3b", x + 10, y - 40, x + 10, y - 34);
  lamp(x + 10, y - 27);
}
function scenic() {
  const drawables: { y: number; fn: () => void }[] = [];
  const register = (y: number, fn: () => void) => drawables.push({ y, fn });
  for (const t of forest) {
    treeShadow(t);
    register(t.y, () => tree(t));
  }
  register(173, gate);
  register(309, millHouse);
  register(276, shop);
  register(270, () => fence(174, 245, 210, 262, 2));
  register(336, () => fence(143, 311, 194, 336, 3));
  register(350, () => fence(416, 265, 448, 280, 2));
  register(315, () => fence(458, 283, 514, 310, 4));
  register(326, () => well(467, 324));
  register(408, () => fence(300, 387, 342, 407, 3));
  register(381, () => fence(726, 369, 782, 342, 4));
  register(332, () => fence(797, 335, 835, 318, 2));
  register(423, footBridge);
  register(336, () => lampPost(700, 335));
  // Signpost and abandoned cart on the open grass below the road.
  register(399, () => {
    post(570, 398, 21);
    poly("#8a7954", [
      [558, 377],
      [579, 373],
      [583, 375],
      [579, 379],
      [558, 382],
    ]);
    line("#b6a07a", 558, 377, 576, 374);
  });
  register(395, () => {
    const x = 867,
      y = 393;
    block(x, y - 15, 4, 22, 17, 7, "#8e7958", "#705e44", "#504535");
    for (const d of [-13, 12]) {
      oval("#48463b", x + d, y - 1, 5, 7);
      oval("#8e8162", x + d, y - 1, 3, 5);
      pt("#504b3e", x + d - 1, y - 2, 2, 2);
    }
    line("#7a6b4c", x + 21, y - 7, x + 39, y, 2);
    barrel(x - 3, y - 13, 0.67);
  });
  for (const [x, y, s] of [
    [157, 279, 9],
    [150, 277, 5],
    [433, 201, 11],
    [445, 203, 5],
    [531, 280, 7],
    [529, 287, 3],
    [726, 429, 11],
    [735, 432, 5],
    [313, 453, 9],
    [304, 455, 5],
    [190, 474, 7],
    [901, 229, 13],
    [914, 232, 6],
    [393, 140, 11],
    [401, 142, 5],
    [592, 485, 9],
    [600, 488, 4],
    [423, 535, 7],
    [150, 348, 8],
  ]) {
    register(y, () => rock(x, y, s));
  }
  drawables.sort((a, b) => a.y - b.y);
  for (const d of drawables) d.fn();
}
function paintWorld(canvas: HTMLCanvasElement) {
  ctx = context2D(canvas);
  seed = 120301;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  terrain();
  forestPlan();
  scenic();
  const vignette = ctx.createRadialGradient(515, 314, 178, 504, 288, 575);
  vignette.addColorStop(0, "rgba(24,30,26,0)");
  vignette.addColorStop(0.8, "rgba(26,32,28,.06)");
  vignette.addColorStop(1, "rgba(20,25,24,.24)");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}
function segmentDistance(x: number, y: number, x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1,
    dy = y2 - y1,
    t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - x1 - t * dx, y - y1 - t * dy);
}
function isWalkable(x: number, y: number) {
  if (x < 12 || x > 946 || y < 30 || y > 570) return false;
  if (x < bank(y) + 4 && !(y > 415 && y < 444 && x > bank(y) - 39)) return false;
  const walls: [number, number, number, number][] = [
    [206, 259, 317, 207],
    [317, 207, 415, 255],
    [473, 88, 605, 149],
    [731, 144, 960, 38],
    [144, 311, 194, 336],
    [458, 283, 514, 310],
    [726, 369, 782, 342],
    [796, 335, 833, 318],
    [299, 387, 342, 407],
  ];
  if (walls.some((p) => segmentDistance(x, y, ...p) < 3.5)) return false;
  if (
    Math.abs(x - 614) / 31 + Math.abs(y - 155) / 16 < 1.05 ||
    Math.abs(x - 726) / 27 + Math.abs(y - 142) / 14 < 1.05
  )
    return false;
  if (Math.hypot(x - 467, (y - 324) * 1.7) < 15) return false;
  return !forest.some((t) => Math.abs(x - t.x) < 4 * t.s && Math.abs(y - t.y) < 3 * t.s);
}
// Redraw a nearby canopy if the camera's actor moves behind that tree.
function paintFront(context: Context, x: number, y: number) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  const old = ctx;
  ctx = context;
  for (const t of forest) if (t.y > y + 1 && t.y < y + 91 * t.s && Math.abs(t.x - x) < 39 * t.s) tree(t);
  ctx = old;
}
export { paintWorld, isWalkable, paintFront };

import { context2D, type Context } from "./canvas.ts";
export interface Appearance {
  role: string;
  weapon?: string;
  head?: string;
  torso?: string;
  facing?: number;
  dead?: boolean;
  moving?: boolean;
  attacking?: boolean;
  boots?: boolean;
  pants?: boolean;
  bag?: boolean;
}
/* Hand-drawn pixel sprites. All coordinates in the painters are source pixels. */

const edge = "#272521";
const ink = "#372f29";
const steel = ["#495452", "#839795", "#bdd1ca", "#e5e6cf"];
const hide = ["#493327", "#795138", "#a87746", "#ce9e60"];
const brass = ["#6c4a24", "#aa7835", "#d5a954", "#f1d591"];
const cloth = {
  vest: ["#263d34", "#436552", "#658366", "#9fa582"],
  shirt: ["#45494a", "#808383", "#aba998", "#d2c8a9"],
  tunic: ["#27424a", "#385f68", "#58848a", "#9db2a0"],
  merchant: ["#4a3835", "#79524a", "#aa7957", "#cda477"],
  bare: ["#704638", "#a57156", "#c4946c", "#e2b588"],
};
function rect(c: Context, color: string, x: number, y: number, w = 1, h = 1) {
  c.fillStyle = color;
  c.fillRect(x, y, w, h);
}
function poly(c: Context, color: string, points: number[]) {
  c.fillStyle = color;
  const ys = points.filter((_, i) => i % 2 === 1),
    n = points.length;
  for (let y = Math.min(...ys); y < Math.max(...ys); y++) {
    const cuts = [],
      yy = y + 0.5;
    for (let j = 0; j < n; j += 2) {
      const k = (j + 2) % n,
        x0 = points[j],
        y0 = points[j + 1],
        x1 = points[k],
        y1 = points[k + 1];
      if ((y0 <= yy && y1 > yy) || (y1 <= yy && y0 > yy)) cuts.push(x0 + ((yy - y0) * (x1 - x0)) / (y1 - y0));
    }
    cuts.sort((a, b) => a - b);
    for (let i = 0; i < cuts.length; i += 2) {
      const x = Math.ceil(cuts[i] - 0.5),
        r = Math.ceil(cuts[i + 1] - 0.5);
      if (r > x) c.fillRect(x, y, r - x, 1);
    }
  }
}
function line(c: Context, color: string, x: number, y: number, x2: number, y2: number) {
  let dx = Math.abs(x2 - x),
    sx = x < x2 ? 1 : -1,
    dy = -Math.abs(y2 - y),
    sy = y < y2 ? 1 : -1,
    err = dx + dy;
  for (;;) {
    rect(c, color, x, y);
    if (x === x2 && y === y2) break;
    const e = 2 * err;
    if (e >= dy) {
      err += dy;
      x += sx;
    }
    if (e <= dx) {
      err += dx;
      y += sy;
    }
  }
}
function oval(c: Context, color: string, x: number, y: number, rx: number, ry: number) {
  for (let h = -ry; h <= ry; h++) {
    const half = Math.floor(rx * Math.sqrt(Math.max(0, 1 - (h * h) / (ry + 0.4) ** 2)));
    rect(c, color, x - half, y + h, half * 2 + 1);
  }
}
function weaponIcon(c: Context, kind: string) {
  const long = kind === "machete";
  poly(
    c,
    edge,
    long
      ? [4, 28, 5, 24, 10, 19, 10, 17, 14, 15, 19, 10, 28, 2, 30, 1, 29, 9, 24, 16, 15, 21, 11, 22, 7, 28]
      : [6, 26, 6, 23, 11, 18, 9, 15, 12, 14, 14, 16, 26, 5, 26, 10, 16, 21, 14, 21, 10, 26, 8, 28],
  );
  poly(c, steel[0], long ? [11, 18, 16, 16, 28, 3, 28, 10, 23, 15, 14, 20] : [13, 17, 25, 6, 24, 10, 15, 20]);
  poly(c, steel[2], long ? [12, 18, 19, 13, 28, 3, 26, 10, 21, 15, 15, 19] : [14, 17, 25, 6, 21, 12, 15, 19]);
  line(c, steel[3], long ? 14 : 15, 17, long ? 26 : 24, long ? 6 : 8);
  line(c, brass[1], 9, 16, 15, 22);
  line(c, brass[3], 9, 15, 15, 21);
  line(c, hide[1], long ? 5 : 7, long ? 26 : 25, 11, 19);
  line(c, hide[2], long ? 6 : 8, long ? 27 : 26, 12, 20);
  rect(c, brass[2], long ? 4 : 6, long ? 26 : 25, 2, 2);
}
function garment(c: Context, key: keyof typeof cloth) {
  const p = cloth[key],
    vest = key === "vest";
  poly(
    c,
    edge,
    [
      4, 13, 7, 7, 12, 5, 15, 4, 19, 5, 22, 5, 27, 8, 29, 14, 24, 17, 22, 15, 22, 22, 24, 26, 18, 28, 9, 27,
      7, 25, 9, 21, 10, 15, 7, 16,
    ],
  );
  poly(
    c,
    p[1],
    [
      5, 13, 8, 8, 13, 6, 18, 7, 21, 6, 26, 9, 28, 14, 24, 15, 21, 12, 21, 21, 23, 25, 17, 27, 9, 25, 11, 20,
      11, 12, 7, 15,
    ],
  );
  poly(c, p[0], [18, 8, 22, 7, 25, 9, 23, 12, 20, 12, 20, 22, 22, 25, 17, 26, 16, 23]);
  poly(c, p[2], [8, 9, 12, 7, 14, 7, 13, 12, 11, 13, 11, 11, 7, 14]);
  line(c, p[2], 12, 14, 11, 22);
  line(c, p[2], 15, 12, 14, 20);
  line(c, p[3], 10, 25, 16, 26);
  line(c, p[2], 17, 26, 21, 25);
  poly(c, edge, [13, 6, 16, 5, 20, 6, 17, 10]);
  line(c, p[3], 13, 6, 16, 9);
  line(c, p[2], 17, 9, 20, 6);
  if (vest) {
    poly(c, hide[0], [6, 13, 9, 8, 11, 8, 9, 14]);
    poly(c, hide[0], [22, 7, 24, 8, 25, 14, 23, 12]);
    line(c, brass[0], 17, 10, 16, 24);
    for (const y of [12, 16, 20, 23]) rect(c, brass[2], 16, y);
  } else {
    line(c, p[3], 5, 13, 7, 14);
    line(c, p[2], 25, 15, 28, 13);
    if (key === "tunic") {
      line(c, hide[0], 11, 20, 20, 21);
      line(c, hide[2], 11, 19, 20, 20);
      rect(c, brass[2], 16, 19, 3, 2);
    }
  }
}
function pickIcon(c: Context) {
  // Worn ash haft and a long asymmetric, steel pick head.
  poly(c, edge, [4, 27, 6, 23, 17, 10, 19, 10, 20, 13, 9, 28, 6, 30, 4, 29]);
  poly(c, hide[1], [5, 27, 18, 11, 20, 12, 8, 28, 6, 29]);
  line(c, hide[3], 7, 25, 17, 12);
  line(c, hide[0], 7, 24, 9, 26);
  rect(c, brass[1], 5, 27, 2);
  poly(c, edge, [6, 3, 13, 4, 19, 7, 23, 10, 27, 15, 29, 20, 29, 23, 26, 19, 21, 15, 17, 12, 12, 8]);
  poly(c, steel[0], [7, 4, 13, 5, 19, 8, 22, 10, 26, 15, 28, 20, 23, 16, 19, 13, 14, 9]);
  poly(c, steel[2], [8, 4, 14, 6, 19, 8, 23, 11, 25, 14, 19, 11, 14, 8]);
  line(c, steel[3], 9, 4, 15, 7);
  line(c, steel[1], 21, 12, 27, 18);
  rect(c, ink, 17, 9, 4, 4);
  rect(c, brass[1], 18, 9, 2, 2);
}

function oreIcon(c: Context, copper: boolean) {
  const crust = copper ? ["#483831", "#736354", "#95816e"] : ["#333e47", "#53606c", "#84909b"];
  const vein = copper ? ["#84503a", "#c17448", "#eda56f"] : ["#536674", "#91a3af", "#cbdada"];
  poly(c, edge, [3, 18, 8, 12, 12, 12, 15, 6, 22, 5, 26, 9, 26, 14, 30, 19, 28, 24, 21, 28, 13, 27, 5, 25]);
  poly(c, crust[1], [4, 18, 9, 13, 13, 14, 16, 7, 22, 6, 25, 10, 24, 15, 28, 19, 27, 23, 20, 26, 7, 24]);
  poly(c, crust[2], [6, 18, 9, 14, 13, 15, 10, 20, 6, 21]);
  poly(c, crust[0], [4, 20, 9, 21, 14, 17, 19, 19, 24, 15, 28, 19, 26, 23, 20, 26, 7, 24]);
  poly(c, vein[1], [11, 16, 16, 9, 20, 8, 17, 14, 14, 17]);
  poly(c, vein[2], [16, 8, 21, 7, 18, 10, 15, 11]);
  poly(c, vein[0], [18, 11, 22, 8, 23, 11, 20, 15, 15, 17]);
  poly(c, vein[1], [17, 20, 22, 16, 24, 17, 21, 20, 18, 23, 15, 23]);
  line(c, vein[2], 18, 20, 22, 17);
  rect(c, vein[1], 8, 21, 3, 2);
  rect(c, vein[2], 9, 20, 2);
  rect(c, copper ? "#74a390" : crust[2], 23, 13, 2);
}

function keyIcon(c: Context) {
  // Scalloped double-bitted key with an open, angular bow.
  poly(
    c,
    edge,
    [
      4, 25, 16, 13, 17, 10, 22, 11, 21, 14, 17, 18, 20, 20, 18, 22, 16, 20, 14, 22, 16, 24, 14, 26, 12, 24,
      8, 28, 5, 28,
    ],
  );
  poly(
    c,
    brass[1],
    [5, 25, 18, 12, 20, 13, 16, 17, 19, 20, 18, 21, 16, 19, 13, 22, 15, 24, 14, 25, 12, 23, 7, 27, 5, 27],
  );
  line(c, brass[3], 6, 25, 18, 13);
  const bow = [
    [17, 8],
    [21, 4],
    [25, 4],
    [28, 7],
    [28, 11],
    [24, 15],
    [20, 15],
    [16, 11],
    [17, 8],
  ];
  for (let i = 1; i < bow.length; i++) {
    const [x, y] = bow[i - 1],
      [x2, y2] = bow[i];
    line(c, edge, x, y + 1, x2, y2 + 1);
    line(c, brass[0], x - 1, y, x2 - 1, y2);
    line(c, brass[2], x, y, x2, y2);
  }
  line(c, brass[3], 18, 7, 21, 4);
  rect(c, brass[3], 23, 4, 3);
}

function claspIcon(c: Context, q: number) {
  const copper = ["#59392c", "#a76242", "#d88d58", "#f4be82"];
  const corner = [copper[2], steel[2], brass[3]][q] || copper[2];
  // Two bevelled straps meet at an open frame with a central tongue.
  const corners = [
    [4, 17],
    [16, 8],
    [28, 12],
    [28, 16],
    [15, 26],
    [4, 22],
    [4, 17],
  ];
  for (let i = 1; i < corners.length; i++) {
    const [x, y] = corners[i - 1],
      [x2, y2] = corners[i];
    for (let off = 0; off < 3; off++) line(c, off === 2 ? edge : copper[0], x, y + off, x2, y2 + off);
    line(c, i < 3 ? corner : copper[1], x, y, x2, y2);
  }
  line(c, copper[1], 5, 18, 16, 10);
  line(c, copper[2], 7, 18, 16, 11);
  line(c, copper[0], 9, 22, 22, 13);
  line(c, corner, 10, 21, 22, 13);
  rect(c, copper[3], 15, 9, 2);
}

function bladeIcon(c: Context, q: number) {
  const trim = [steel[1], brass[2], "#80bdba"][q] || steel[1];
  poly(c, edge, [3, 26, 9, 20, 9, 17, 12, 17, 22, 6, 29, 4, 29, 12, 25, 18, 17, 22, 13, 22, 7, 29, 4, 29]);
  poly(c, steel[0], [11, 19, 23, 7, 28, 5, 27, 13, 24, 17, 18, 21, 14, 21]);
  poly(c, steel[2], [13, 18, 23, 8, 27, 6, 25, 13, 22, 15, 17, 20, 14, 20]);
  poly(c, steel[1], [14, 18, 23, 9, 26, 8, 22, 13, 20, 14, 17, 17]);
  line(c, steel[3], 16, 20, 24, 16);
  line(c, steel[3], 24, 16, 27, 11);
  rect(c, steel[0], 25, 9);
  poly(c, hide[1], [4, 26, 10, 19, 12, 21, 7, 27, 5, 28]);
  line(c, hide[2], 5, 26, 10, 21);
  line(c, trim, 9, 18, 14, 22);
  rect(c, trim, 4, 26, 2, 2);
  if (q > 0) {
    line(c, trim, 17, 16, 21, 12);
    rect(c, brass[3], 10, 19, 2);
  }
  if (q === 2) {
    line(c, "#d7f0dc", 20, 13, 23, 10);
    rect(c, "#ffe9a7", 5, 26, 2);
    rect(c, "#79b3af", 7, 24, 2);
  }
}

function lanternIcon(c: Context) {
  const iron = "#555851";
  line(c, edge, 10, 10, 10, 6);
  line(c, iron, 10, 6, 13, 3);
  line(c, steel[2], 13, 3, 18, 3);
  line(c, iron, 18, 3, 21, 6);
  line(c, edge, 21, 6, 21, 10);
  poly(
    c,
    edge,
    [6, 11, 12, 8, 19, 7, 25, 10, 25, 13, 24, 14, 24, 23, 26, 25, 18, 29, 7, 26, 7, 23, 9, 22, 8, 14, 6, 13],
  );
  poly(c, brass[0], [8, 12, 17, 9, 23, 11, 23, 13, 15, 15, 8, 13]);
  poly(c, "#a86632", [10, 14, 16, 15, 17, 24, 10, 22]);
  poly(c, "#ea9b42", [16, 15, 22, 13, 22, 22, 17, 25]);
  poly(c, "#ffe598", [17, 22, 17, 18, 19, 15, 19, 19, 20, 17, 21, 21, 19, 23]);
  line(c, brass[1], 9, 13, 10, 23);
  line(c, brass[2], 16, 15, 17, 24);
  line(c, brass[3], 10, 11, 17, 9);
  poly(c, brass[1], [8, 24, 16, 25, 24, 22, 24, 25, 17, 28, 8, 26]);
  line(c, brass[2], 10, 25, 17, 27);
  rect(c, brass[3], 15, 26, 2);
}

function item(c: Context, k: string, q: number) {
  if (k === "pick") return pickIcon(c);
  if (k === "copper" || k === "iron") return oreIcon(c, k === "copper");
  if (k === "key") return keyIcon(c);
  if (k === "clasp") return claspIcon(c, q);
  if (k === "blade") return bladeIcon(c, q);
  if (k === "lantern") return lanternIcon(c);
  if (k === "machete" || k === "knife") return weaponIcon(c, k);
  if (k === "vest" || k === "shirt" || k === "tunic") return garment(c, k);
  if (k === "brooch") {
    poly(
      c,
      edge,
      [
        4, 16, 8, 12, 11, 8, 16, 7, 19, 8, 24, 10, 27, 13, 27, 17, 23, 19, 21, 23, 17, 25, 12, 24, 9, 21, 6,
        20,
      ],
    );
    poly(
      c,
      brass[1],
      [5, 16, 11, 12, 13, 9, 17, 8, 23, 11, 26, 14, 25, 17, 21, 18, 20, 22, 16, 24, 12, 22, 10, 19, 7, 19],
    );
    line(c, brass[3], 6, 16, 13, 10);
    line(c, brass[2], 17, 9, 24, 12);
    line(c, brass[2], 10, 20, 15, 23);
    poly(c, "#163e40", [10, 15, 13, 11, 19, 10, 22, 14, 20, 19, 15, 22, 11, 20]);
    poly(c, "#23716d", [11, 15, 14, 12, 18, 11, 21, 14, 19, 18, 15, 20, 12, 19]);
    poly(c, "#55b49f", [12, 15, 15, 12, 18, 12, 18, 14, 14, 17]);
    rect(c, "#d7efe0", 14, 13, 3, 1);
    rect(c, brass[3], 10, 17, 2, 2);
    rect(c, brass[3], 21, 14, 2);
  } else if (k === "mug") {
    poly(
      c,
      edge,
      [19, 10, 25, 8, 29, 10, 29, 17, 25, 21, 21, 22, 19, 26, 12, 27, 6, 24, 5, 10, 10, 7, 17, 7, 21, 9],
    );
    poly(c, steel[1], [20, 12, 25, 10, 27, 11, 27, 16, 24, 19, 20, 20]);
    poly(c, ink, [21, 13, 25, 12, 25, 16, 22, 18, 21, 18]);
    poly(c, steel[0], [6, 11, 20, 10, 20, 24, 17, 26, 12, 26, 7, 23]);
    poly(c, steel[1], [7, 12, 16, 13, 18, 12, 17, 24, 12, 25, 8, 23]);
    line(c, steel[2], 8, 13, 9, 21);
    rect(c, steel[2], 11, 14, 2, 10);
    rect(c, steel[0], 15, 13, 1, 10);
    oval(c, steel[2], 13, 10, 7, 2);
    oval(c, ink, 13, 10, 5, 1);
    line(c, steel[3], 7, 10, 10, 9);
    line(c, steel[2], 8, 23, 12, 25);
    line(c, steel[3], 21, 11, 24, 10);
  } else if (k === "pants") {
    poly(c, edge, [8, 5, 21, 5, 24, 6, 23, 14, 25, 25, 19, 28, 16, 22, 14, 17, 13, 26, 7, 27, 6, 25, 8, 14]);
    poly(c, "#645442", [9, 7, 22, 7, 21, 13, 23, 25, 20, 26, 17, 18, 15, 14, 12, 16, 12, 24, 8, 25, 9, 14]);
    poly(c, "#87705a", [10, 9, 14, 9, 13, 14, 11, 19, 10, 24, 8, 24, 10, 14]);
    line(c, "#a38a66", 10, 7, 21, 7);
    line(c, "#92785b", 18, 12, 21, 24);
    line(c, hide[0], 9, 9, 22, 9);
    rect(c, brass[1], 15, 8, 3, 2);
    rect(c, brass[3], 16, 8);
  } else if (k === "boots") {
    for (const [x, y] of [
      [5, 0],
      [-3, 4],
    ]) {
      c.save();
      c.translate(x, y);
      poly(
        c,
        edge,
        [11, 6, 21, 5, 21, 10, 19, 17, 21, 20, 21, 22, 16, 25, 8, 25, 4, 23, 5, 20, 10, 17, 12, 14],
      );
      poly(c, hide[1], [12, 7, 20, 6, 19, 10, 17, 17, 20, 20, 16, 23, 9, 24, 6, 22, 8, 20, 12, 17, 14, 14]);
      poly(c, hide[2], [13, 7, 17, 7, 16, 10, 15, 16, 12, 18, 14, 13]);
      line(c, hide[3], 12, 7, 18, 6);
      line(c, hide[0], 14, 11, 18, 10);
      line(c, hide[2], 7, 21, 13, 18);
      c.restore();
    }
  } else if (k === "scarf") {
    poly(
      c,
      edge,
      [
        4, 17, 7, 13, 14, 9, 21, 7, 25, 8, 28, 12, 23, 18, 21, 21, 24, 25, 20, 26, 16, 22, 12, 25, 10, 22, 14,
        18, 8, 20,
      ],
    );
    poly(
      c,
      "#833c36",
      [
        5, 17, 10, 13, 17, 10, 23, 8, 27, 12, 22, 17, 19, 21, 22, 24, 20, 24, 16, 21, 12, 24, 12, 21, 16, 17,
        8, 19,
      ],
    );
    poly(c, "#b65542", [8, 15, 17, 10, 24, 9, 25, 11, 18, 13, 12, 16, 7, 17]);
    line(c, "#d4875e", 13, 12, 19, 10);
    line(c, "#532c2c", 12, 18, 23, 13);
    rect(c, "#de9870", 18, 19, 2);
  } else if (k === "leather") {
    poly(
      c,
      edge,
      [
        3, 14, 9, 12, 10, 7, 14, 8, 17, 5, 20, 9, 25, 8, 25, 12, 29, 15, 25, 18, 27, 22, 22, 23, 19, 27, 16,
        24, 9, 26, 9, 22, 4, 22, 6, 17,
      ],
    );
    poly(
      c,
      hide[1],
      [
        5, 14, 10, 13, 11, 9, 15, 10, 17, 7, 20, 11, 24, 9, 23, 13, 27, 15, 23, 18, 25, 21, 21, 22, 18, 25,
        16, 23, 10, 24, 11, 20, 6, 21, 8, 17,
      ],
    );
    poly(
      c,
      hide[2],
      [7, 14, 12, 13, 12, 10, 16, 11, 17, 9, 19, 12, 23, 11, 21, 15, 17, 16, 11, 20, 8, 20, 10, 16],
    );
    line(c, hide[3], 11, 13, 15, 11);
    line(c, hide[0], 15, 21, 22, 17);
    rect(c, hide[2], 18, 19, 2);
    rect(c, hide[3], 11, 16, 2);
  } else if (k === "thread") {
    line(c, "#ba9b69", 14, 22, 22, 25);
    line(c, "#d7c698", 23, 25, 28, 21);
    line(c, "#c7c9bd", 21, 23, 28, 16);
    poly(
      c,
      edge,
      [6, 19, 13, 10, 13, 7, 17, 5, 21, 6, 25, 10, 24, 13, 21, 14, 14, 23, 14, 25, 10, 27, 5, 24, 3, 21],
    );
    poly(c, hide[1], [5, 20, 14, 9, 16, 6, 20, 7, 24, 10, 23, 12, 20, 12, 13, 23, 13, 25, 10, 25, 6, 23]);
    poly(c, "#aa8e63", [8, 19, 15, 9, 21, 13, 14, 23, 10, 22]);
    for (let i = 0; i < 5; i++) {
      line(c, "#d8c896", 10 + i, 18 - i * 2, 15 + i, 21 - i * 2);
    }
    line(c, hide[3], 15, 7, 18, 6);
    line(c, hide[2], 5, 20, 10, 24);
  } else if (k === "pouch") {
    poly(
      c,
      edge,
      [
        6, 16, 7, 12, 9, 10, 9, 6, 13, 3, 18, 4, 21, 7, 20, 11, 24, 13, 26, 19, 25, 24, 22, 27, 15, 29, 8, 26,
        5, 23,
      ],
    );
    poly(c, hide[2], [10, 10, 10, 7, 14, 4, 18, 5, 20, 8, 19, 11, 17, 12, 17, 7, 14, 6, 12, 7, 12, 10]);
    poly(c, hide[0], [8, 13, 13, 10, 21, 13, 24, 16, 25, 22, 23, 25, 17, 28, 9, 26, 6, 22]);
    poly(c, hide[1], [8, 14, 14, 11, 20, 13, 22, 16, 23, 23, 19, 26, 13, 27, 8, 24, 7, 20]);
    poly(c, hide[2], [8, 14, 14, 11, 20, 13, 22, 16, 17, 20, 12, 21, 7, 17]);
    line(c, hide[3], 8, 14, 14, 12);
    line(c, hide[0], 8, 18, 13, 21);
    line(c, hide[3], 15, 20, 19, 18);
    const fittings = [brass[1], "#a4bfbc", "#f8cb61"];
    rect(c, edge, 13, 18, 4, 5);
    rect(c, fittings[Math.min(2, q)] || brass[1], 14, 18, 3, 3);
    rect(c, "#f1deb1", 14, 18);
    if (q > 0) {
      for (let x = 10; x <= 20; x += 2) rect(c, fittings[Math.min(2, q)], x, 24 - (x > 16 ? 1 : 0));
    }
  } else if (k === "thimble") {
    poly(c, edge, [9, 21, 11, 8, 14, 5, 21, 6, 24, 10, 26, 23, 21, 27, 11, 26, 7, 23]);
    poly(c, brass[1], [10, 21, 12, 9, 16, 6, 21, 8, 23, 12, 24, 22, 18, 24]);
    oval(c, brass[2], 17, 10, 5, 3);
    rect(c, brass[3], 12, 11, 2, 9);
    for (let y = 10; y < 21; y += 3) for (let x = 15; x < 22; x += 3) rect(c, brass[0], x, y);
    line(c, brass[3], 9, 21, 16, 24);
    line(c, brass[2], 16, 24, 24, 21);
  } else if (k === "jade") {
    line(c, brass[2], 5, 4, 16, 16);
    line(c, brass[1], 16, 16, 26, 4);
    poly(c, brass[0], [16, 12, 24, 20, 16, 30, 8, 20]);
    poly(c, brass[3], [16, 13, 23, 20, 16, 28, 9, 20]);
    poly(c, "#146b5a", [16, 15, 21, 20, 16, 26, 11, 20]);
    poly(c, "#68e2af", [16, 15, 17, 20, 11, 20]);
    rect(c, "#e7ffdc", 14, 17, 2, 2);
  } else if (k === "swift") {
    item(c, "boots", 0);
    for (const x of [7, 17]) {
      line(c, brass[2], x, 9, x + 5, 10);
      line(c, brass[3], x, 11, x + 4, 12);
      rect(c, brass[3], x + 1, 13, 2, 3);
    }
  } else if (k === "coin") {
    oval(c, brass[0], 16, 18, 10, 7);
    oval(c, brass[2], 16, 16, 10, 6);
    oval(c, brass[1], 16, 16, 7, 4);
    line(c, brass[3], 8, 15, 14, 11);
    line(c, brass[2], 15, 14, 17, 18);
    line(c, brass[2], 16, 14, 20, 15);
    rect(c, brass[3], 18, 15);
  }
}
const icons = new Map<string, string>();
export function iconURL(kind: string, q = 0) {
  const key = kind + ":" + q;
  const cached = icons.get(key);
  if (cached) return cached;
  const small = document.createElement("canvas");
  small.width = small.height = 32;
  item(context2D(small), kind, q);
  const img = document.createElement("canvas");
  img.width = img.height = 48;
  const c = context2D(img);
  c.imageSmoothingEnabled = false;
  c.drawImage(small, 0, 0, 48, 48);
  const url = img.toDataURL();
  icons.set(key, url);
  return url;
}
export function drawChest(c: Context, x: number, y: number, open: boolean) {
  c.save();
  c.translate(Math.round(x), Math.round(y));
  oval(c, "#362f25", 1, -1, 18, 4);
  poly(c, edge, [-18, -14, 5, -20, 18, -15, 18, -4, -4, 2, -18, -3]);
  poly(c, "#805234", [-17, -13, -4, -9, -4, 0, -17, -4]);
  poly(c, "#a47446", [-3, -9, 17, -15, 17, -5, -3, 0]);
  for (let j = 0; j < 2; j++) {
    line(c, "#583c2c", -16, -10 + j * 3, -5, -7 + j * 3);
    line(c, "#6d4a30", -3, -7 + j * 3, 16, -12 + j * 3);
  }
  if (open) {
    poly(c, edge, [-18, -13, -17, -25, 4, -31, 6, -19, -3, -9]);
    poly(c, "#745034", [-16, -14, -16, -24, 3, -29, 4, -20]);
    line(c, hide[3], -14, -23, 2, -27);
    poly(c, "#392b23", [-16, -13, 4, -19, 16, -15, -3, -10]);
    line(c, brass[2], -16, -13, -4, -9);
  } else {
    poly(c, edge, [-18, -14, -17, -19, -14, -21, 6, -26, 12, -24, 17, -20, 18, -15, -3, -8]);
    poly(c, "#9b7147", [-17, -15, -16, -18, -13, -20, 6, -25, 11, -23, 16, -19, 17, -16, -3, -10]);
    line(c, "#ba9160", -14, -20, 6, -25);
    line(c, "#b08350", -12, -18, 8, -23);
    line(c, "#715035", -8, -15, 12, -20);
    line(c, "#7f593b", -5, -12, 15, -18);
    for (const i of [0, 14]) {
      poly(
        c,
        steel[0],
        [
          -14 + i,
          -20 - i * 0.25,
          -11 + i,
          -21 - i * 0.25,
          -4 + i,
          -14 - i * 0.25,
          -4 + i,
          -10 - i * 0.25,
          -7 + i,
          -9 - i * 0.25,
          -7 + i,
          -13 - i * 0.25,
        ].map(Math.round),
      );
    }
  }
  for (const i of [0, 14]) {
    const dy = i ? 4 : 0;
    rect(c, steel[0], -2 + i, -9 - dy, 2, 8);
    rect(c, steel[2], -2 + i, -8 - dy);
    rect(c, steel[1], -2 + i, -3 - dy);
  }
  rect(c, brass[0], 5, -13, 4, 6);
  rect(c, brass[2], 5, -13, 3, 4);
  rect(c, edge, 6, -11);
  rect(c, brass[3], 5, -13);
  c.restore();
}
function leg(c: Context, x: number, y: number, front: boolean, boots: boolean, pants: boolean) {
  const dark = pants ? "#514739" : "#8c624c",
    light = pants ? "#847257" : "#be8f6c";
  poly(c, edge, [
    x - 2,
    y,
    x + 3,
    y,
    x + 3,
    y + 5,
    x + 2,
    y + 7,
    x + 2,
    y + 10,
    x + 4,
    y + 11,
    x + 4,
    y + 13,
    x - 2,
    y + 13,
    x - 3,
    y + 11,
    x - 2,
    y + 7,
  ]);
  poly(c, front ? light : dark, [x - 1, y, x + 2, y, x + 2, y + 5, x + 1, y + 8, x - 1, y + 8, x - 2, y + 5]);
  rect(c, dark, x, y + 5, 2);
  if (boots) {
    rect(c, front ? "#916747" : "#664a37", x - 2, y + 7, 4, 2);
    rect(c, front ? "#71503a" : "#483b2e", x - 1, y + 9, 3, 3);
    rect(c, front ? "#a17a50" : "#775d42", x + 1, y + 11, 3);
  } else rect(c, light, x - 1, y + 8, 3, 4);
}
export function drawPerson(c: Context, x: number, y: number, s: Appearance, t = 0) {
  c.save();
  c.translate(Math.round(x), Math.round(y));
  oval(c, "rgba(24,22,18,.40)", 0, 0, s.dead ? 12 : 9, 3);
  c.scale(s.facing === -1 ? -1 : 1, 1);
  if (s.dead) {
    c.rotate(-Math.PI / 2);
    c.translate(2, 10);
    c.scale(0.65, 0.78);
  }
  const m = s.role === "merchant",
    hero = s.role === "hero",
    raider = s.role === "raider",
    scout = s.role === "scout";
  const torso =
    s.torso === undefined ? (m ? "merchant" : hero ? "tunic" : raider ? "shirt" : "vest") : s.torso;
  const p = m
    ? cloth.merchant
    : torso === "shirt" || torso === "vest" || torso === "tunic"
      ? cloth[torso]
      : cloth.bare;
  const step = s.moving ? Math.sin(t * 13) : 0;
  const armSwing = Math.round(step * 1.6),
    movingY = s.moving ? Math.round(Math.abs(step)) : 0;
  const face = m ? ["#875841", "#bf8e67", "#d9ad7d"] : ["#815340", "#c18d65", "#e6b98a"];
  leg(c, -3 + Math.round(step * 2), -13, false, s.boots !== false, s.pants !== false);
  leg(c, 2 - Math.round(step * 2), -13, true, s.boots !== false, s.pants !== false);
  c.translate(0, -movingY);
  // Far shoulder and sleeve, glimpsed beyond the torso.
  poly(c, edge, [-5, -29, -8, -27, -10, -20, -9, -17, -4, -18, -2, -25]);
  poly(c, p[0], [-5, -28, -7, -26, -9, -20, -7, -18, -4, -20, -2, -26]);
  rect(c, face[0], -9, -18 + armSwing, 3, 4);
  rect(c, face[1], -9, -16 + armSwing, 2, 2);
  if (hero) {
    poly(
      c,
      "#222f33",
      [-5, -30, -7, -28, -8, -22, -9, -17, -10, -12, -6, -12, -3, -14, 0, -12, 1, -17, -1, -27],
    );
    poly(c, "#354f55", [-5, -29, -7, -24, -7, -19, -9, -13, -6, -14, -4, -18, -2, -27]);
    line(c, "#607d78", -6, -27, -8, -18);
  }
  const foreman = s.role === "foreman";
  const width = m || foreman ? 2 : 0;
  poly(c, edge, [
    -6 - width,
    -27,
    -3,
    -30,
    2,
    -30,
    6 + width,
    -27,
    6 + width,
    -22,
    4 + width,
    -20,
    4 + width,
    -17,
    6 + width,
    -13,
    4,
    -11,
    -1,
    -12,
    -5,
    -11,
    -7 - width,
    -13,
    -5 - width,
    -18,
    -6 - width,
    -21,
  ]);
  poly(c, p[1], [
    -5 - width,
    -26,
    -2,
    -29,
    2,
    -28,
    5 + width,
    -26,
    5 + width,
    -22,
    3 + width,
    -20,
    4 + width,
    -16,
    5 + width,
    -14,
    2,
    -13,
    -1,
    -14,
    -5 - width,
    -12,
    -6 - width,
    -14,
    -4 - width,
    -18,
    -5 - width,
    -22,
  ]);
  poly(c, p[0], [-4 - width, -25, -2, -27, 0, -24, -1, -20, -2, -17, -1, -14, -5, -13, -4 - width, -18]);
  poly(c, p[2], [0, -27, 3, -27, 5 + width, -25, 4, -22, 2, -23, 1, -19, 0, -21]);
  rect(c, p[2], 2, -17, 2, 3);
  line(c, p[2], -5, -13, -2, -14);
  if (m) {
    poly(
      c,
      hide[0],
      [-3, -28, 0, -27, 0, -24, 3, -25, 3, -27, 5, -26, 4, -22, 5, -12, 1, -10, -5, -12, -4, -22],
    );
    poly(c, hide[1], [-3, -24, 3, -24, 4, -13, 1, -12, -4, -13]);
    line(c, hide[2], -2, -22, -2, -16);
  } else if (torso === "vest") {
    line(c, "#a4a787", 1, -27, 1, -17);
    for (const y0 of [-24, -21, -18]) rect(c, brass[1], 1, y0);
  } else if (hero) {
    line(c, hide[0], -4, -28, 3, -19);
    line(c, hide[2], -3, -28, 4, -19);
    rect(c, brass[2], 0, -24, 2);
  }
  rect(c, "#443327", -5 - width, -17, 10 + width * 2, 2);
  rect(c, brass[2], 1, -17, 3, 2);
  rect(c, hide[0], 2, -16);
  if (s.bag) {
    rect(c, edge, -7, -17, 5, 6);
    rect(c, hide[2], -7, -16, 4, 3);
    rect(c, brass[2], -6, -14);
  }
  rect(c, face[0], -1, -31, 5, 4);
  rect(c, face[1], 1, -31, 2, 3);
  // A three-quarter face, projecting brow, nose, jaw and shaded ear.
  poly(
    c,
    edge,
    [
      -5, -37, -3, -40, 1, -41, 5, -39, 6, -36, 5, -35, 7, -33, 6, -32, 5, -32, 4, -29, 1, -28, -2, -30, -3,
      -32, -5, -33,
    ],
  );
  poly(
    c,
    face[0],
    [-4, -36, -2, -39, 2, -39, 5, -37, 4, -35, 6, -33, 4, -32, 4, -30, 1, -29, -2, -31, -3, -34],
  );
  poly(c, face[1], [-1, -36, 1, -38, 4, -37, 4, -35, 5, -34, 6, -33, 3, -33, 3, -31, 0, -31, -2, -33]);
  rect(c, face[2], 1, -36, 3);
  rect(c, "#3b322d", 3, -35);
  rect(c, face[2], 4, -34);
  rect(c, face[2], 1, -32);
  rect(c, face[1], -3, -35, 2, 3);
  rect(c, face[0], -3, -34);
  const hair = m ? "#817a64" : raider ? "#503a30" : hero ? "#584435" : "#524939";
  poly(c, hair, [-5, -37, -3, -40, 0, -41, 4, -40, 5, -38, 1, -38, -2, -36, -2, -34, -4, -33, -5, -34]);
  line(c, m ? "#aaa58a" : "#886c50", -3, -39, 0, -40);
  if (hero) {
    rect(c, "#49362d", -1, -31, 2, 2);
    line(c, "#70513c", 0, -30, 3, -30);
  }
  if (m) {
    poly(c, "#a79c83", [-1, -32, 1, -31, 4, -32, 4, -30, 2, -28, 0, -29]);
    poly(c, edge, [-6, -38, -5, -41, -3, -42, 2, -42, 5, -40, 6, -38, 1, -37, -4, -36]);
    poly(c, "#826449", [-5, -39, -3, -41, 2, -41, 5, -39, 0, -38, -4, -37]);
    line(c, brass[1], -3, -39, 2, -40);
  }
  if (foreman) {
    poly(c, "#443933", [-3, -34, -1, -33, 1, -32, 4, -33, 6, -32, 5, -29, 2, -26, -1, -27, -3, -30]);
    line(c, "#826e5b", -2, -33, 0, -29);
    line(c, "#a69278", 1, -30, 2, -28);
    rect(c, "#69584c", 3, -31, 2, 2);
    rect(c, "#645a4e", 2, -37, 3);
  }
  if (s.head === "scarf" || (s.head === undefined && raider)) {
    poly(
      c,
      "#6c322f",
      [-5, -37, -3, -40, 1, -41, 4, -40, 6, -38, 5, -36, 1, -37, -3, -35, -5, -34, -6, -31, -8, -32, -7, -36],
    );
    poly(c, "#b65143", [-5, -37, -2, -39, 1, -40, 4, -39, 5, -38, 0, -38, -4, -36]);
    rect(c, "#d98763", -2, -39, 3);
    line(c, "#a54b37", -6, -35, -7, -32);
  } else if (scout && s.head === undefined) {
    rect(c, "#354b3c", -4, -38, 8, 2);
    line(c, "#6d805e", -4, -37, 2, -38);
  }
  const thrust = s.attacking ? Math.round(4 + 3 * Math.sin(t * 17)) : 0;
  const hx = 7 + thrust - armSwing,
    hy = -19 + (s.attacking ? -4 : 0) + armSwing;
  poly(c, edge, [3, -27, 6, -28, 8, -26, 9, -23, hx + 2, hy, hx + 1, hy + 3, hx - 2, hy + 3, 4, -21, 3, -24]);
  poly(c, torso === "vest" ? face[0] : p[1], [4, -26, 6, -27, 7, -25, 8, -23, 6, -21, 4, -22]);
  rect(c, torso === "vest" ? face[2] : p[3], 5, -26, 2);
  line(c, face[0], 6, -22, hx - 1, hy);
  line(c, face[1], 7, -22, hx, hy);
  if (s.weapon === "pick") {
    poly(c, edge, [hx - 4, hy + 5, hx + 7, hy - 13, hx + 10, hy - 12, hx - 1, hy + 7]);
    line(c, hide[2], hx - 2, hy + 5, hx + 8, hy - 12);
    line(c, hide[3], hx + 2, hy - 2, hx + 8, hy - 12);
    poly(c, edge, [
      hx - 1,
      hy - 16,
      hx + 4,
      hy - 16,
      hx + 9,
      hy - 14,
      hx + 14,
      hy - 10,
      hx + 17,
      hy - 5,
      hx + 16,
      hy - 4,
      hx + 11,
      hy - 9,
      hx + 6,
      hy - 12,
    ]);
    line(c, steel[2], hx, hy - 16, hx + 7, hy - 14);
    line(c, steel[1], hx + 9, hy - 13, hx + 15, hy - 7);
    rect(c, brass[1], hx + 7, hy - 13, 2, 2);
  } else if (s.weapon === "blade") {
    poly(c, edge, [
      hx - 2,
      hy + 3,
      hx + 2,
      hy - 3,
      hx + 10,
      hy - 12,
      hx + 16,
      hy - 14,
      hx + 15,
      hy - 7,
      hx + 11,
      hy - 3,
      hx + 5,
      hy,
      hx + 2,
      hy,
      hx,
      hy + 4,
    ]);
    poly(c, steel[1], [
      hx + 3,
      hy - 2,
      hx + 11,
      hy - 11,
      hx + 15,
      hy - 13,
      hx + 14,
      hy - 8,
      hx + 10,
      hy - 4,
      hx + 4,
      hy - 1,
    ]);
    line(c, steel[3], hx + 5, hy - 1, hx + 12, hy - 5);
    line(c, steel[2], hx + 12, hy - 5, hx + 14, hy - 9);
    line(c, brass[2], hx + 1, hy - 3, hx + 5, hy);
  } else if (s.weapon) {
    const long = s.weapon === "machete",
      reach = long ? 12 : 8;
    poly(c, edge, [
      hx - 2,
      hy + 3,
      hx - 1,
      hy,
      hx + 2,
      hy - 2,
      hx + reach + 1,
      hy - reach - 1,
      hx + reach + 1,
      hy - reach + 3,
      hx + 4,
      hy + 1,
      hx + 2,
      hy + 1,
      hx,
      hy + 4,
    ]);
    poly(c, steel[1], [hx + 2, hy - 1, hx + reach, hy - reach, hx + reach, hy - reach + 3, hx + 4, hy]);
    line(c, steel[3], hx + 3, hy - 1, hx + reach, hy - reach);
    line(c, hide[2], hx - 1, hy + 2, hx + 2, hy - 1);
    if (long) line(c, brass[2], hx + 1, hy - 3, hx + 4, hy);
  }
  rect(c, face[0], hx - 1, hy, 3, 3);
  rect(c, face[2], hx - 1, hy, 2);
  c.restore();
}

import type { Floor, Metal } from "./types.ts";
import { TUNNEL_RADIUS } from "./generator.ts";
import { randomStream } from "./seed.ts";

type Context = CanvasRenderingContext2D;
type Point = [number, number];

interface MineArt {
  background(c: Context, seed: number): void;
  rail(c: Context, points: Point[]): void;
  stone(c: Context, x: number, y: number): void;
  wagon(c: Context, x: number, y: number): void;
  lantern(c: Context, x: number, y: number): void;
  vein(c: Context, x: number, y: number, kind: Metal): void;
  frame(c: Context, x: number, y: number, width: number, height: number): void;
}

// All geometry comes from the generator. Decorative rolls use their own stream.
export function paintDepth(canvas: HTMLCanvasElement, floor: Floor, art: MineArt) {
  const c = canvas.getContext("2d");
  if (!c) throw new Error("Canvas 2D unavailable");
  const { rooms, edges, sites } = floor.layout;
  const random = randomStream(floor.seed ^ 0x85ebca6b);
  const position = (index: number): Point => [rooms[index].x, rooms[index].y];
  c.save();
  art.background(c, floor.seed);

  function tunnelShape(extra: number, offset: number) {
    const path = new Path2D();
    for (const { x, y, radius } of rooms) {
      path.moveTo(x + radius + extra, y + offset);
      path.ellipse(x, y + offset, radius + extra, radius * 0.7 + extra, 0, 0, 2 * Math.PI);
      path.closePath();
    }
    for (const [a, b] of edges) {
      const [x, y] = position(a),
        [endX, endY] = position(b);
      const angle = Math.atan2(endY - y, endX - x);
      const dx = Math.sin(angle) * (TUNNEL_RADIUS + extra);
      const dy = -Math.cos(angle) * (TUNNEL_RADIUS + extra);
      path.moveTo(x + dx, y + dy + offset);
      path.lineTo(endX + dx, endY + dy + offset);
      path.lineTo(endX - dx, endY - dy + offset);
      path.lineTo(x - dx, y - dy + offset);
      path.closePath();
    }
    return path;
  }

  for (const [extra, offset, color] of [
    [6, -18, "#596161"],
    [5, -15, "#393e40"],
    [3, 4, "#252b2a"],
  ] as const) {
    c.fillStyle = color;
    c.fill(tunnelShape(extra, offset));
  }
  c.save();
  c.clip(tunnelShape(0, 0));
  c.fillStyle = "#524e42";
  c.fillRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < 30000; i++) {
    c.fillStyle = i % 2 ? "#716651" : "#403f36";
    c.fillRect(Math.floor(random() * 960), Math.floor(random() * 580), 1 + Math.floor(random() * 5), 2);
  }
  for (const [a, b] of edges) art.rail(c, [position(a), position(b)]);
  c.restore();

  for (const [i, room] of rooms.entries()) {
    const { x, y, radius } = room;
    for (let j = 0; j < 18; j++) {
      const angle = random() * Math.PI + Math.PI;
      art.stone(c, x + Math.cos(angle) * radius, y + Math.sin(angle) * radius * 0.7);
    }
    if (!Object.values(sites).includes(i) && random() < 0.6) art.wagon(c, x + 20, y);
    const lx = x - 48,
      ly = y - 18;
    art.lantern(c, lx, ly);
    const halo = c.createRadialGradient(lx, ly, 0, lx, ly, 65);
    halo.addColorStop(0, "#ffc25961");
    halo.addColorStop(1, "#ffc25900");
    c.fillStyle = halo;
    c.fillRect(lx - 65, ly - 65, 130, 130);
  }
  art.vein(c, ...position(sites.copperVein), "copper");
  art.vein(c, ...position(sites.ironVein), "iron");
  for (const site of ["up", "down"] as const) {
    if (sites[site] === undefined) continue;
    const [x, y] = position(sites[site]);
    art.frame(c, x, y, 52, 33);
    c.fillStyle = "#1b2020";
    c.fillRect(x - 19, y - 24, 38, 29);
    for (let i = 0; i < 6; i++) {
      c.fillStyle = site === "up" ? "#ccaa74" : "#846e53";
      c.fillRect(x - 15 + i, y - 21 + i * 5, 28, 2);
    }
  }
  c.restore();
}

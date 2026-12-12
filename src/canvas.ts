export type Context = CanvasRenderingContext2D;
export type Point = [number, number];

export function context2D(canvas: HTMLCanvasElement): Context {
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Браузер не поддерживает Canvas 2D.");
  return context;
}

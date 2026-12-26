// Gestos propios: compara la forma de la mano con las muestras grabadas.
import type { CustomGesture } from "../config";
import type { Hand, Point } from "./detector";

/** Diferencia media por punto, en tamaños de mano, a partir de la que no se parece. */
const MAX_DISTANCE = 0.1;
/** Inclinaciones de la mano que se prueban, en radianes. */
const TILTS = [-0.35, -0.175, 0, 0.175, 0.35];
const NEIGHBOURS = 3;

/** Forma de la mano sin importar dónde está ni su tamaño. */
export function shape(points: Point[]): number[] {
  const [wrist] = points;
  const size = Math.max(...points.map(({ x, y }) => Math.hypot(x - wrist.x, y - wrist.y))) || 1;
  const round = (value: number) => Math.round(value * 1000) / 1000;
  return points.flatMap(({ x, y }) => [round((x - wrist.x) / size), round((y - wrist.y) / size)]);
}

function difference(a: number[], b: number[], mirror: 1 | -1, tilt: number): number {
  const [sin, cos] = [Math.sin(tilt), Math.cos(tilt)];
  let sum = 0;
  for (let i = 0; i < a.length; i += 2) {
    const [x, y] = [a[i] * mirror, a[i + 1]];
    sum += Math.hypot(x * cos - y * sin - b[i], x * sin + y * cos - b[i + 1]);
  }
  return sum / (a.length / 2);
}

/** Vale con cualquiera de las dos manos, y un poco inclinada. */
const closest = (a: number[], b: number[]) =>
  Math.min(...TILTS.flatMap((tilt) => [difference(a, b, 1, tilt), difference(a, b, -1, tilt)]));

/** Si la mano se parece a un gesto propio, lo devuelve en lugar del de MediaPipe. */
export function applyCustom(hand: Hand | null, customs: CustomGesture[]): Hand | null {
  if (!hand || customs.length === 0) return hand;
  const current = shape(hand.points);
  let best = { id: "", distance: MAX_DISTANCE };
  for (const { id, samples } of customs) {
    const nearest = samples
      .map((sample) => closest(current, sample))
      .sort((a, b) => a - b)
      .slice(0, NEIGHBOURS);
    if (nearest.length === 0) continue;
    const distance = nearest.reduce((sum, value) => sum + value, 0) / nearest.length;
    if (distance < best.distance) best = { id, distance };
  }
  if (!best.id) return hand;
  return { ...hand, gesture: best.id, score: 1 - best.distance / MAX_DISTANCE / 2 };
}

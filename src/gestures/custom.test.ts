import { expect, test } from "vitest";
import { applyCustom, shape } from "./custom";
import type { Hand, Point } from "./detector";

/** Dedos con distinta longitud: 1 estirado, 0 doblado. */
function hand(
  fingers: number[],
  { x = 0.5, y = 0.8, size = 0.4, mirror = 1, noise = 0, tilt = 0 } = {},
) {
  const points: Point[] = [{ x, y }];
  fingers.forEach((length, finger) => {
    for (let joint = 1; joint <= 4; joint++) {
      const reach = (0.4 + 0.15 * joint * length) * size;
      const angle = ((finger - 2) * 0.3 + tilt) * mirror;
      const shake = Math.sin(points.length * 7) * noise * size;
      points.push({ x: x + Math.sin(angle) * reach + shake, y: y - Math.cos(angle) * reach });
    }
  });
  return { gesture: "Victory", score: 0.8, points } satisfies Hand;
}

const SPIDER = [1, 1, 0, 0, 1];
const custom = {
  id: "custom-1",
  name: "Araña",
  samples: [0, 0.01, 0.02].map((noise) => shape(hand(SPIDER, { noise }).points)),
};
const recognize = (seen: Hand) => applyCustom(seen, [custom])!.gesture;

test("reconoce el gesto en otro sitio, a otra distancia y con la otra mano", () => {
  expect(recognize(hand(SPIDER, { noise: 0.03 }))).toBe("custom-1");
  expect(recognize(hand(SPIDER, { x: 0.2, y: 0.4, size: 0.15 }))).toBe("custom-1");
  expect(recognize(hand(SPIDER, { mirror: -1 }))).toBe("custom-1");
  expect(recognize(hand(SPIDER, { tilt: 0.25 }))).toBe("custom-1");
});

test("otras posturas siguen siendo las de MediaPipe", () => {
  for (const other of [
    [1, 1, 1, 1, 1],
    [0, 0, 0, 0, 0],
    [0, 1, 1, 0, 0],
  ]) {
    expect(recognize(hand(other))).toBe("Victory");
  }
  expect(applyCustom(null, [custom])).toBeNull();
});

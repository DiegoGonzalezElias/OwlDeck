import { expect, test } from "vitest";
import { Meter } from "./meter";

test("calcula fps, media y la pausa más larga", () => {
  const meter = new Meter(0);
  meter.add(90, 100);
  meter.add(180, 200);
  meter.add(670, 700);
  expect(meter.summary(1000)).toEqual({ frames: 3, fps: 3, averageMs: 20, longestGapMs: 500 });
});

test("si se detiene, la pausa llega hasta el final del tramo", () => {
  const meter = new Meter(0);
  meter.add(5, 10);
  expect(meter.summary(5010).longestGapMs).toBe(5000);
});

test("sin fotogramas no divide entre cero", () => {
  expect(new Meter(0).summary(0)).toEqual({ frames: 0, fps: 0, averageMs: 0, longestGapMs: 0 });
});

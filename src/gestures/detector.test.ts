import { expect, test } from "vitest";
import { ARMED_MS, Detector, type DetectorOptions, type GestureEvent, type Hand } from "./detector";

const OPTIONS: DetectorOptions = {
  minScore: 0.6,
  holdMs: 400,
  cooldownMs: 1000,
  activation: "none",
  activationGesture: "Open_Palm",
};

/** Mano de tamaño 0,2 con los dedos estirados hacia arriba. */
function hand(gesture: string, { x = 0.5, y = 0.5, score = 0.9, pinch = false } = {}): Hand {
  const points = Array.from({ length: 21 }, () => ({ x, y }));
  points[0] = { x, y: y + 0.2 };
  for (const base of [5, 9, 13, 17]) {
    for (let joint = 0; joint < 4; joint++) {
      points[base + joint] = { x: x + (base - 9) / 100, y: y - joint * 0.05 };
    }
  }
  points[8] = { x, y: y - 0.1 };
  points[4] = pinch ? { x: x + 0.01, y: y - 0.1 } : { x: x + 0.15, y };
  return { gesture, score, points };
}

/** Simula la cámara a 10 imágenes por segundo, como la de la placa. */
class Scene {
  time = 1000;
  events: GestureEvent[] = [];
  readonly detector: Detector;

  constructor(options: Partial<DetectorOptions> = {}) {
    this.detector = new Detector({ ...OPTIONS, ...options });
  }

  show(ms: number, at: (progress: number) => Hand | null) {
    for (let elapsed = 0; elapsed < ms; elapsed += 100) {
      this.events.push(...this.detector.update(this.time, at(elapsed / ms)));
      this.time += 100;
    }
    return this;
  }

  hold = (gesture: string, ms: number) => this.show(ms, () => hand(gesture));
  away = (ms: number) => this.show(ms, () => null);
  ids = () => this.events.map((event) => (event.type === "gesture" ? event.id : event.steps));
}

test("un gesto mantenido se ejecuta una sola vez", () => {
  expect(new Scene().hold("Victory", 300).ids()).toEqual([]);
  expect(new Scene().hold("Victory", 6000).ids()).toEqual(["Victory"]);
  expect(new Scene().hold("Victory", 800).away(1200).hold("Victory", 800).ids()).toEqual([
    "Victory",
    "Victory",
  ]);
});

test("un fallo de una imagen no interrumpe el gesto", () => {
  const scene = new Scene().hold("Victory", 200).hold("None", 100).hold("Victory", 300);
  expect(scene.ids()).toEqual(["Victory"]);
});

test("ignora los gestos poco claros, y los que se ven un momento", () => {
  const doubtful = new Scene().show(3000, () => hand("Victory", { score: 0.5 }));
  expect(doubtful.ids()).toEqual([]);
  const changing = new Scene();
  for (let i = 0; i < 10; i++) changing.hold("Victory", 200).hold("Thumb_Up", 200);
  expect(changing.ids()).toEqual([]);
});

test("respeta la espera entre gestos", () => {
  expect(new Scene().hold("Victory", 500).hold("Thumb_Up", 900).ids()).toEqual(["Victory"]);
  expect(new Scene().hold("Victory", 500).hold("Thumb_Up", 2000).ids()).toEqual([
    "Victory",
    "Thumb_Up",
  ]);
});

test("con gesto de activación, los demás no hacen nada sin él", () => {
  const scene = new Scene({ activation: "gesture" }).hold("Victory", 2000);
  expect(scene.ids()).toEqual([]);
  scene.away(500).hold("Open_Palm", 600);
  expect(scene.detector.isArmed(scene.time)).toBe(true);
  scene.hold("Victory", 800);
  expect(scene.ids()).toEqual(["Victory"]);
  // Cada activación sirve para un gesto
  scene.away(1500).hold("Thumb_Up", 1000);
  expect(scene.ids()).toEqual(["Victory"]);
});

test("la activación caduca", () => {
  const scene = new Scene({ activation: "gesture" }).hold("Open_Palm", 600).away(ARMED_MS);
  expect(scene.hold("Victory", 1000).ids()).toEqual([]);
});

test("con botón de activación, solo mientras se pulsa", () => {
  const scene = new Scene({ activation: "button" }).hold("Victory", 1000);
  expect(scene.ids()).toEqual([]);
  scene.away(500);
  scene.detector.buttonHeld = true;
  expect(scene.hold("Victory", 1000).ids()).toEqual(["Victory"]);
});

test("deslizar, desde el punto de vista del usuario, sin contar como palma", () => {
  const swipe = (from: number, to: number, gesture = "Open_Palm") =>
    new Scene().show(500, (progress) => hand(gesture, { x: from + (to - from) * progress })).ids();
  expect(swipe(0.8, 0.2)).toEqual(["swipeRight"]);
  expect(swipe(0.2, 0.8)).toEqual(["swipeLeft"]);
  expect(swipe(0.5, 0.6, "None")).toEqual([]);
});

test("mover la mano despacio no es deslizar", () => {
  const slow = new Scene().show(4000, (progress) => hand("None", { x: 0.8 - 0.6 * progress }));
  expect(slow.ids()).toEqual([]);
});

test("pellizcar y subir la mano da pasos positivos", () => {
  const total = (from: number, to: number) => {
    const scene = new Scene()
      .show(400, () => hand("None", { y: from, pinch: true }))
      .show(1000, (progress) => hand("None", { y: from + (to - from) * progress, pinch: true }));
    return scene.events.reduce((sum, e) => sum + (e.type === "pinch" ? e.steps : 1000), 0);
  };
  expect(total(0.6, 0.3)).toBeGreaterThanOrEqual(5);
  expect(total(0.6, 0.3)).toBeLessThanOrEqual(7);
  expect(total(0.3, 0.6)).toBeLessThanOrEqual(-5);
  expect(total(0.5, 0.5)).toBe(0);
});

test("la mano abierta y el puño no son un pellizco", () => {
  const fist = hand("None", { pinch: true });
  for (const tip of [12, 16, 20]) fist.points[tip] = { x: 0.5, y: 0.6 };
  const scene = new Scene().show(500, () => fist);
  scene.show(1000, (progress) => ({
    ...fist,
    points: fist.points.map(({ x, y }) => ({ x, y: y - progress * 0.3 })),
  }));
  expect(scene.ids()).toEqual([]);
});

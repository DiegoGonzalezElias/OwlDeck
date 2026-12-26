// Convierte lo que ve MediaPipe en gestos del usuario. Lógica pura: no toca la cámara ni React.

export interface Point {
  /** De 0 a 1, desde la izquierda de la imagen (sin espejo). */
  x: number;
  /** De 0 a 1, desde arriba. */
  y: number;
}

export interface Hand {
  /** Gesto reconocido, o "None". */
  gesture: string;
  score: number;
  /** Los 21 puntos de la mano. */
  points: Point[];
}

export interface DetectorOptions {
  minScore: number;
  holdMs: number;
  cooldownMs: number;
  activation: "none" | "gesture" | "button";
  activationGesture: string;
}

export type GestureEvent = { type: "gesture"; id: string } | { type: "pinch"; steps: number };

/** Cuánto espera un gesto después del de activación. */
export const ARMED_MS = 5000;
/** Fallos breves de MediaPipe que no cuentan como soltar el gesto. */
const GAP_MS = 250;
/** Velocidad de la mano, en anchos de imagen por segundo, a partir de la que no está quieta. */
const STILL_SPEED = 0.5;
const SWIPE_MS = 500;
const SWIPE_DISTANCE = 0.28;
const PINCH_HOLD_MS = 150;
const PINCH_STEP = 0.04;

const WRIST = 0;
const THUMB_TIP = 4;
const INDEX_TIP = 8;
const MIDDLE_BASE = 9;

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Pulgar e índice juntos con los demás dedos estirados; si no, un puño también valdría. */
function isPinching(points: Point[], already: boolean): boolean {
  const wrist = points[WRIST];
  const size = distance(wrist, points[MIDDLE_BASE]);
  const extended = [12, 16].every(
    (tip) => distance(points[tip], wrist) > distance(points[tip - 2], wrist),
  );
  // Para soltar hay que separar más que para empezar: evita parpadeos
  const limit = already ? 0.5 : 0.3;
  return extended && distance(points[THUMB_TIP], points[INDEX_TIP]) < size * limit;
}

export class Detector {
  /** Si está pulsado el botón de activación, o uno que combina con gestos. */
  buttonHeld = false;

  private armedUntil = 0;
  private quietUntil = 0;
  private candidate: { id: string; since: number; seen: number } | null = null;
  /** Gesto ya ejecutado, que hay que soltar antes de repetirlo. */
  private spent: { id: string; seen: number } | null = null;
  private trail: (Point & { time: number })[] = [];
  private pinch: { since: number; seen: number; y: number; active: boolean } | null = null;

  constructor(public options: DetectorOptions) {}

  isArmed(time: number): boolean {
    if (this.buttonHeld) return true;
    switch (this.options.activation) {
      case "none":
        return true;
      case "button":
        return false;
      case "gesture":
        return time < this.armedUntil;
    }
  }

  update(time: number, hand: Hand | null): GestureEvent[] {
    if (hand) {
      const { x, y } = hand.points[MIDDLE_BASE];
      this.trail.push({ x, y, time });
    }
    this.trail = this.trail.filter((point) => time - point.time <= SWIPE_MS);

    const pinch = this.updatePinch(time, hand);
    if (pinch) return pinch;
    if (time < this.quietUntil) {
      this.candidate = null;
      this.updateSpent(time, hand);
      return [];
    }
    return this.updateSwipe(time) ?? this.updateStatic(time, hand);
  }

  /** `null` si no está pellizcando. */
  private updatePinch(time: number, hand: Hand | null): GestureEvent[] | null {
    const { pinch } = this;
    if (!hand || !isPinching(hand.points, !!pinch?.active)) {
      if (!pinch) return null;
      if (time - pinch.seen <= GAP_MS) return pinch.active ? [] : null;
      this.pinch = null;
      if (pinch.active) this.fired(time);
      return null;
    }
    const { y } = hand.points[INDEX_TIP];
    if (!pinch) {
      if (time < this.quietUntil || !this.isArmed(time)) return null;
      this.pinch = { since: time, seen: time, y, active: false };
      return null;
    }
    pinch.seen = time;
    if (!pinch.active) {
      if (time - pinch.since < PINCH_HOLD_MS) return null;
      pinch.active = true;
      pinch.y = y;
      this.candidate = null;
    }
    const steps = Math.trunc((pinch.y - y) / PINCH_STEP);
    if (steps === 0) return [];
    pinch.y -= steps * PINCH_STEP;
    return [{ type: "pinch", steps }];
  }

  private updateSwipe(time: number): GestureEvent[] | null {
    if (this.trail.length < 3 || !this.isArmed(time)) return null;
    const last = this.trail.at(-1)!;
    if (last.time !== time) return null;
    const start = this.trail.reduce((far, point) =>
      Math.abs(last.x - point.x) > Math.abs(last.x - far.x) ? point : far,
    );
    const dx = last.x - start.x;
    if (Math.abs(dx) < SWIPE_DISTANCE || Math.abs(last.y - start.y) > Math.abs(dx) / 2) return null;
    this.fired(time);
    // La cámara mira al usuario: su derecha es la izquierda de la imagen
    return [{ type: "gesture", id: dx < 0 ? "swipeRight" : "swipeLeft" }];
  }

  private updateStatic(time: number, hand: Hand | null): GestureEvent[] {
    this.updateSpent(time, hand);
    const { minScore, holdMs, activation, activationGesture } = this.options;
    const id = this.visible(hand);
    if (!id || id === this.spent?.id || !this.isStill()) {
      if (this.candidate && time - this.candidate.seen > GAP_MS) this.candidate = null;
      return [];
    }
    if (hand!.score < minScore) return [];
    if (this.candidate?.id !== id || time - this.candidate.seen > GAP_MS) {
      this.candidate = { id, since: time, seen: time };
    }
    this.candidate.seen = time;
    if (time - this.candidate.since < holdMs) return [];

    if (activation === "gesture" && !this.buttonHeld && id === activationGesture) {
      this.armedUntil = time + ARMED_MS;
      this.spent = { id, seen: time };
      this.candidate = null;
      return [];
    }
    if (!this.isArmed(time)) return [];
    this.fired(time);
    this.spent = { id, seen: time };
    return [{ type: "gesture", id }];
  }

  private visible(hand: Hand | null): string | null {
    return hand && hand.gesture !== "None" && hand.gesture !== "" ? hand.gesture : null;
  }

  private updateSpent(time: number, hand: Hand | null) {
    if (!this.spent) return;
    if (this.visible(hand) === this.spent.id) this.spent.seen = time;
    else if (time - this.spent.seen > GAP_MS) this.spent = null;
  }

  private isStill(): boolean {
    const last = this.trail.at(-1);
    const before = this.trail.findLast((point) => last && last.time - point.time >= 80);
    if (!last || !before) return true;
    return (distance(last, before) / (last.time - before.time)) * 1000 < STILL_SPEED;
  }

  private fired(time: number) {
    this.quietUntil = time + this.options.cooldownMs;
    this.armedUntil = 0;
    this.candidate = null;
    this.trail = [];
  }
}

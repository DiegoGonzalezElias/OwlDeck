export interface Summary {
  frames: number;
  fps: number;
  averageMs: number;
  /** Mayor tiempo sin procesar ningún fotograma: delata las pausas que la media esconde. */
  longestGapMs: number;
}

/** Acumula las mediciones de un tramo. Los tiempos son los de performance.now(). */
export class Meter {
  private frames = 0;
  private totalMs = 0;
  private longestGapMs = 0;
  private lastEnd: number;
  private readonly start: number;

  constructor(now: number) {
    this.start = now;
    this.lastEnd = now;
  }

  add(begin: number, end: number) {
    this.frames += 1;
    this.totalMs += end - begin;
    this.longestGapMs = Math.max(this.longestGapMs, end - this.lastEnd);
    this.lastEnd = end;
  }

  summary(now: number): Summary {
    const elapsed = now - this.start;
    return {
      frames: this.frames,
      fps: elapsed > 0 ? (this.frames * 1000) / elapsed : 0,
      averageMs: this.frames > 0 ? this.totalMs / this.frames : 0,
      longestGapMs: Math.max(this.longestGapMs, now - this.lastEnd),
    };
  }
}

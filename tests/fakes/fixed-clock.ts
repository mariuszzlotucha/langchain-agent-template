import type { Clock } from "../../src/ports/clock.js";

/** Clock that returns the time given to the constructor or the last `set`. */
export class FixedClock implements Clock {
  #now: Date;

  constructor(now: Date = new Date(0)) {
    this.#now = now;
  }

  set(now: Date): void {
    this.#now = now;
  }

  now(): Date {
    return new Date(this.#now.getTime());
  }
}

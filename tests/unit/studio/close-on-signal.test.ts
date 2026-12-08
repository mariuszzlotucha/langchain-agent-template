import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { closeCoreOnSignal, type SignalProcess } from "../../../src/studio/close-on-signal.js";

/** A process that only records the signals sent to it. */
class FakeProcess extends EventEmitter implements SignalProcess {
  readonly pid = 4242;
  readonly kills: Array<[number, string]> = [];

  kill(pid: number, signal: string): boolean {
    this.kills.push([pid, signal]);
    return true;
  }
}

/** One turn of the timers queue: the `catch` and `finally` of the listener have run by then. */
const settled = () => new Promise<void>((resolve) => setImmediate(resolve));

describe("closeCoreOnSignal", () => {
  it.each(["SIGTERM", "SIGINT"] as const)(
    "closes the core on %s and sends the signal again when nobody else ends the process",
    async (signal) => {
      const proc = new FakeProcess();
      const close = vi.fn(async () => {});
      closeCoreOnSignal({ close }, proc);

      proc.emit(signal);
      await settled();

      expect(close).toHaveBeenCalledTimes(1);
      expect(proc.kills).toEqual([[4242, signal]]);
    },
  );

  it("sends the signal only after the core is closed", async () => {
    const proc = new FakeProcess();
    let finishClose = (): void => {};
    const close = vi.fn(() => new Promise<void>((resolve) => (finishClose = resolve)));
    closeCoreOnSignal({ close }, proc);

    proc.emit("SIGTERM");
    await settled();
    expect(proc.kills).toEqual([]);

    finishClose();
    await settled();
    expect(proc.kills).toEqual([[4242, "SIGTERM"]]);
  });

  it("leaves the end of the process to a listener registered after it (the dev server's exit hook)", async () => {
    const proc = new FakeProcess();
    const close = vi.fn(async () => {});
    closeCoreOnSignal({ close }, proc);
    const exitHook = vi.fn();
    proc.once("SIGTERM", exitHook);

    proc.emit("SIGTERM");
    await settled();

    expect(close).toHaveBeenCalledTimes(1);
    expect(exitHook).toHaveBeenCalledTimes(1);
    expect(proc.kills).toEqual([]);
  });

  it("still ends the process when close fails", async () => {
    const proc = new FakeProcess();
    const close = vi.fn(async () => {
      throw new Error("pool is gone");
    });
    closeCoreOnSignal({ close }, proc);

    proc.emit("SIGTERM");
    await settled();

    expect(proc.kills).toEqual([[4242, "SIGTERM"]]);
  });

  it("listens once: a second signal is not handled here", async () => {
    const proc = new FakeProcess();
    const close = vi.fn(async () => {});
    closeCoreOnSignal({ close }, proc);

    proc.emit("SIGTERM");
    proc.emit("SIGTERM");
    await settled();

    expect(close).toHaveBeenCalledTimes(1);
    expect(proc.listenerCount("SIGTERM")).toBe(0);
  });
});

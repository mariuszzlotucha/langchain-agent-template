import type { Core } from "../composition.js";

type StopSignal = "SIGTERM" | "SIGINT";

/** The part of `process` this module uses; a test passes a fake. */
export interface SignalProcess {
  readonly pid: number;
  once(signal: StopSignal, listener: () => void): unknown;
  listenerCount(signal: StopSignal): number;
  kill(pid: number, signal: StopSignal): unknown;
}

/**
 * Closes the core when the process is told to stop. The dev CLI stops the server process on every
 * reload and on Ctrl+C; without this the runs still queued for LangSmith are lost with it.
 *
 * Best effort. A signal listener replaces the default end of the process, so somebody has to end
 * it. Under the dev server its own exit hook does, after its cleanup (it may end the process
 * before `close` returns). With no other listener the signal is sent again once the core is
 * closed: this listener is gone (`once`), so the process ends the default way.
 */
export function closeCoreOnSignal(core: Pick<Core, "close">, proc: SignalProcess = process): void {
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    proc.once(signal, () => {
      // Read now: `once` listeners registered after this one are still counted while it runs.
      const endedByAnotherListener = proc.listenerCount(signal) > 0;
      void core
        .close()
        // A failed close must not keep the process alive.
        .catch(() => undefined)
        .finally(() => {
          if (!endedByAnotherListener) proc.kill(proc.pid, signal);
        });
    });
  }
}

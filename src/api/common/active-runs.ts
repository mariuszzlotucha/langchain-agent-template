import { Injectable } from "@nestjs/common";

/** Controllers of running agent runs, aborted together when the application shuts down. */
@Injectable()
export class ActiveRuns {
  private readonly controllers = new Set<AbortController>();

  get size(): number {
    return this.controllers.size;
  }

  /** Returns the function that unregisters the controller. */
  register(controller: AbortController): () => void {
    this.controllers.add(controller);
    return () => {
      this.controllers.delete(controller);
    };
  }

  /**
   * Aborts with a `DOMException` named `AbortError`, so `toAppError` gives `RUN_ABORTED`:
   * a string reason would reach the run as `new Error(reason)` and end as `INTERNAL`.
   */
  abortAll(reason: string): void {
    for (const controller of this.controllers) {
      controller.abort(new DOMException(reason, "AbortError"));
    }
  }
}

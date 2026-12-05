import { Injectable } from "@nestjs/common";

/**
 * Controllers of running agent runs, aborted together when the application shuts down.
 * After `abortAll` a newly registered run is aborted at once with the same reason.
 */
@Injectable()
export class ActiveRuns {
  private readonly controllers = new Set<AbortController>();
  private shutdownReason: string | undefined;

  get size(): number {
    return this.controllers.size;
  }

  /** Returns the function that unregisters the controller. */
  register(controller: AbortController): () => void {
    if (this.shutdownReason !== undefined) {
      controller.abort(new DOMException(this.shutdownReason, "AbortError"));
    }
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
    this.shutdownReason = reason;
    for (const controller of this.controllers) {
      controller.abort(new DOMException(reason, "AbortError"));
    }
  }
}

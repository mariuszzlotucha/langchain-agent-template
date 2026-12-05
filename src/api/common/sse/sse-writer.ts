import { formatSseEvent, type SseEvent } from "./sse-event.js";

/** The part of an Express `Response` that SSE needs. A fake `EventEmitter` replaces it in tests. */
export interface SseTarget {
  status(code: number): unknown;
  setHeader(name: string, value: string): unknown;
  flushHeaders(): void;
  write(chunk: string): boolean;
  end(): void;
  on(event: "close", listener: () => void): unknown;
  readonly writableFinished: boolean;
  readonly headersSent: boolean;
  /** `true` when the client left before `open()`: its `close` event has already been emitted. */
  readonly destroyed: boolean;
}

export interface SseWriterOptions {
  /** Interval of the `: ping` comment that keeps proxies from closing an idle stream. */
  heartbeatMs?: number;
}

const DEFAULT_HEARTBEAT_MS = 15_000;

/**
 * SSE over a response, without Nest. A client disconnect is `close` while `writableFinished` is
 * still `false` (finding 13): `req` emits `close` also after a normal end, so it cannot tell them
 * apart. After `closed` nothing is written.
 */
export class SseWriter {
  private readonly heartbeatMs: number;
  private readonly listeners: Array<() => void> = [];
  private heartbeat: ReturnType<typeof setInterval> | undefined;
  private nextId = 1;
  private ended = false;
  private isClosed = false;

  constructor(
    private readonly target: SseTarget,
    options: SseWriterOptions = {},
  ) {
    this.heartbeatMs = options.heartbeatMs ?? DEFAULT_HEARTBEAT_MS;
  }

  get closed(): boolean {
    return this.isClosed;
  }

  open(): void {
    this.target.status(200);
    this.target.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    this.target.setHeader("Cache-Control", "no-cache, no-transform");
    this.target.setHeader("Connection", "keep-alive");
    this.target.setHeader("X-Accel-Buffering", "no");
    this.target.on("close", () => this.handleTargetClose());
    if (this.target.destroyed) {
      // No `close` event will come: the writer is closed from the start and writes nothing.
      this.isClosed = true;
      return;
    }
    this.target.flushHeaders();
    this.heartbeat = setInterval(() => this.write(": ping\n\n"), this.heartbeatMs);
  }

  send(event: SseEvent): void {
    if (this.isClosed) return;
    this.write(formatSseEvent(event, this.nextId));
    this.nextId += 1;
  }

  /** Stops the heartbeat and ends the response once. */
  close(): void {
    this.isClosed = true;
    this.stopHeartbeat();
    if (this.ended) return;
    this.ended = true;
    this.target.end();
  }

  onClientClose(listener: () => void): void {
    this.listeners.push(listener);
  }

  private handleTargetClose(): void {
    if (this.target.writableFinished) return;
    this.isClosed = true;
    this.stopHeartbeat();
    for (const listener of this.listeners) listener();
  }

  // Ignores `write()` returning `false` (no backpressure): a slow client buffers the run's output
  // in memory. Output is bounded by the model's limits; revisit with rate limits (S-10).
  private write(chunk: string): void {
    if (!this.isClosed) this.target.write(chunk);
  }

  private stopHeartbeat(): void {
    if (this.heartbeat === undefined) return;
    clearInterval(this.heartbeat);
    this.heartbeat = undefined;
  }
}

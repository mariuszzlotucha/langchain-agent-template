import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type SseTarget, SseWriter } from "../../../src/api/common/sse/sse-writer.js";

class FakeTarget extends EventEmitter implements SseTarget {
  statusCode = 0;
  headers: Record<string, string> = {};
  writes: string[] = [];
  flushed = 0;
  ended = 0;
  writableFinished = false;
  headersSent = false;
  destroyed = false;

  status(code: number): this {
    this.statusCode = code;
    return this;
  }
  setHeader(name: string, value: string): this {
    this.headers[name] = value;
    return this;
  }
  flushHeaders(): void {
    this.flushed += 1;
    this.headersSent = true;
  }
  write(chunk: string): boolean {
    this.writes.push(chunk);
    return true;
  }
  end(): void {
    this.ended += 1;
  }
}

afterEach(() => {
  vi.useRealTimers();
});

describe("SseWriter", () => {
  it("sets status 200, SSE headers and flushes them on open", () => {
    const target = new FakeTarget();
    const writer = new SseWriter(target);
    writer.open();
    expect(target.statusCode).toBe(200);
    expect(target.headers).toEqual({
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    expect(target.flushed).toBe(1);
    writer.close();
  });

  it("sends events with ids rising from 1", () => {
    const target = new FakeTarget();
    const writer = new SseWriter(target);
    writer.open();
    writer.send({ type: "tool_call", data: { name: "get_ticket" } });
    writer.send({ type: "done", data: {} });
    expect(target.writes).toEqual([
      'event: tool_call\nid: 1\ndata: {"name":"get_ticket"}\n\n',
      "event: done\nid: 2\ndata: {}\n\n",
    ]);
    writer.close();
  });

  it("writes a heartbeat every heartbeatMs until close", () => {
    vi.useFakeTimers();
    const target = new FakeTarget();
    const writer = new SseWriter(target, { heartbeatMs: 1000 });
    writer.open();
    vi.advanceTimersByTime(2500);
    expect(target.writes).toEqual([": ping\n\n", ": ping\n\n"]);
    writer.close();
    vi.advanceTimersByTime(5000);
    expect(target.writes).toHaveLength(2);
  });

  it("defaults the heartbeat to 15000 ms", () => {
    vi.useFakeTimers();
    const target = new FakeTarget();
    const writer = new SseWriter(target);
    writer.open();
    vi.advanceTimersByTime(14_999);
    expect(target.writes).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(target.writes).toEqual([": ping\n\n"]);
    writer.close();
  });

  it("marks closed and calls listeners when the client closes before finish", () => {
    vi.useFakeTimers();
    const target = new FakeTarget();
    const writer = new SseWriter(target, { heartbeatMs: 1000 });
    const listener = vi.fn();
    writer.onClientClose(listener);
    writer.open();
    target.emit("close");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(writer.closed).toBe(true);
    writer.send({ type: "done", data: {} });
    vi.advanceTimersByTime(5000);
    expect(target.writes).toEqual([]);
  });

  it("does not call listeners on close after a finished response", () => {
    const target = new FakeTarget();
    const writer = new SseWriter(target);
    const listener = vi.fn();
    writer.onClientClose(listener);
    writer.open();
    target.writableFinished = true;
    target.emit("close");
    expect(listener).not.toHaveBeenCalled();
    writer.close();
  });

  it("is closed after open when the client is already gone", () => {
    vi.useFakeTimers();
    const target = new FakeTarget();
    target.destroyed = true;
    const writer = new SseWriter(target, { heartbeatMs: 1000 });
    writer.open();
    expect(writer.closed).toBe(true);
    writer.send({ type: "done", data: {} });
    vi.advanceTimersByTime(5000);
    expect(target.writes).toEqual([]);
    writer.close();
  });

  it("writes nothing after close and ends the target only once", () => {
    const target = new FakeTarget();
    const writer = new SseWriter(target);
    writer.open();
    writer.close();
    writer.close();
    writer.send({ type: "done", data: {} });
    expect(target.writes).toEqual([]);
    expect(target.ended).toBe(1);
    expect(writer.closed).toBe(true);
  });
});

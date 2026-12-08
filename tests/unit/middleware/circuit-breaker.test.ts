import { AIMessage } from "@langchain/core/messages";
import { fakeModel } from "@langchain/core/testing";
import { describe, expect, it, vi } from "vitest";
import {
  type Circuit,
  type CircuitLabel,
  CircuitOpenError,
  type CircuitOptions,
  type CircuitState,
  circuitBreakerMiddleware,
  createCircuit,
  isModelFailure,
} from "../../../src/middleware/circuit-breaker.js";
import { FixedClock } from "../../fakes/fixed-clock.js";

const T0 = new Date("2026-12-08T10:00:00.000Z");
const LABEL = "primary";

const withStatus = (status: number) => Object.assign(new Error(String(status)), { status });
const named = (name: string) => Object.assign(new Error(name), { name });

/** A circuit with `failureThreshold: 2` and `openMs: 1000` on a fixed clock; records transitions. */
function setup(overrides: Partial<CircuitOptions> = {}) {
  const clock = new FixedClock(T0);
  const transitions: Array<{ label: string; to: CircuitState }> = [];
  const circuit = createCircuit({
    failureThreshold: 2,
    openMs: 1000,
    clock,
    onTransition: (event) => transitions.push(event),
    ...overrides,
  });
  const advance = (ms: number) => clock.set(new Date(clock.now().getTime() + ms));
  return { circuit, clock, transitions, advance, key: {} };
}

/** A call that fails with `error`; resolves to what `run` rejected with. */
const fail = (
  circuit: Circuit,
  key: object,
  error: unknown = withStatus(503),
  signal?: AbortSignal,
) =>
  circuit
    .run(
      key,
      LABEL,
      async () => {
        throw error;
      },
      { signal },
    )
    .then(
      () => {
        throw new Error("expected run to reject");
      },
      (e: unknown) => e,
    );

const succeed = (circuit: Circuit, key: object) => circuit.run(key, LABEL, async () => "ok");

/** A call that stays in flight until the test settles it. */
function pending<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { call: () => promise, resolve, reject };
}

/** Two failures: with the default threshold the circuit of `key` is open afterwards. */
async function open(circuit: Circuit, key: object) {
  await fail(circuit, key);
  await fail(circuit, key);
}

describe("createCircuit", () => {
  it("is closed for a key it has not seen", () => {
    const { circuit, key } = setup();
    expect(circuit.state(key)).toBe("closed");
  });

  it("returns the result of the call and rethrows its error unchanged", async () => {
    const { circuit, key } = setup();
    const failure = withStatus(503);
    await expect(succeed(circuit, key)).resolves.toBe("ok");
    expect(await fail(circuit, key, failure)).toBe(failure);
  });

  it("opens after two failures in a row and then rejects without calling", async () => {
    const { circuit, key, transitions } = setup();

    await fail(circuit, key);
    expect(circuit.state(key)).toBe("closed");
    await fail(circuit, key);

    expect(circuit.state(key)).toBe("open");
    expect(transitions).toEqual([{ label: LABEL, to: "open" }]);

    const call = vi.fn(async () => "ok");
    await expect(circuit.run(key, LABEL, call)).rejects.toBeInstanceOf(CircuitOpenError);
    expect(call).not.toHaveBeenCalled();
    expect(transitions).toHaveLength(1);
  });

  it("resets the failure count on a success between failures", async () => {
    const { circuit, key, transitions } = setup();

    await fail(circuit, key);
    await succeed(circuit, key);
    await fail(circuit, key);

    expect(circuit.state(key)).toBe("closed");
    expect(transitions).toEqual([]);
  });

  it("still rejects 999 ms after opening and lets a probe through at 1000 ms", async () => {
    const { circuit, key, transitions, advance } = setup();
    await open(circuit, key);
    const call = vi.fn(async () => "ok");

    advance(999);
    await expect(circuit.run(key, LABEL, call)).rejects.toBeInstanceOf(CircuitOpenError);
    expect(call).not.toHaveBeenCalled();
    expect(circuit.state(key)).toBe("open");

    advance(1);
    const probe = pending<string>();
    const running = circuit.run(key, LABEL, probe.call);
    expect(circuit.state(key)).toBe("half_open");
    expect(transitions).toEqual([
      { label: LABEL, to: "open" },
      { label: LABEL, to: "half_open" },
    ]);
    probe.resolve("ok");
    await expect(running).resolves.toBe("ok");
  });

  it("does not recompute the state from the clock in state()", async () => {
    const { circuit, key, advance } = setup();
    await open(circuit, key);
    advance(5000);
    expect(circuit.state(key)).toBe("open");
  });

  it("allows one probe at a time in half_open", async () => {
    const { circuit, key, advance } = setup();
    await open(circuit, key);
    advance(1000);

    const probe = pending<string>();
    const running = circuit.run(key, LABEL, probe.call);
    const second = vi.fn(async () => "second");

    await expect(circuit.run(key, LABEL, second)).rejects.toBeInstanceOf(CircuitOpenError);
    expect(second).not.toHaveBeenCalled();
    expect(circuit.state(key)).toBe("half_open");

    probe.resolve("ok");
    await expect(running).resolves.toBe("ok");
  });

  it("closes when the probe succeeds and counts failures from zero again", async () => {
    const { circuit, key, transitions, advance } = setup();
    await open(circuit, key);
    advance(1000);

    await succeed(circuit, key);

    expect(circuit.state(key)).toBe("closed");
    expect(transitions).toEqual([
      { label: LABEL, to: "open" },
      { label: LABEL, to: "half_open" },
      { label: LABEL, to: "closed" },
    ]);
    await fail(circuit, key);
    expect(circuit.state(key)).toBe("closed");
  });

  it("opens again with a new opening time when the probe fails", async () => {
    const { circuit, key, transitions, advance } = setup();
    await open(circuit, key);
    advance(1000);
    const failure = withStatus(503);

    expect(await fail(circuit, key, failure)).toBe(failure);

    expect(circuit.state(key)).toBe("open");
    expect(transitions).toEqual([
      { label: LABEL, to: "open" },
      { label: LABEL, to: "half_open" },
      { label: LABEL, to: "open" },
    ]);

    const call = vi.fn(async () => "ok");
    advance(999);
    await expect(circuit.run(key, LABEL, call)).rejects.toBeInstanceOf(CircuitOpenError);
    expect(call).not.toHaveBeenCalled();

    advance(1);
    await expect(circuit.run(key, LABEL, call)).resolves.toBe("ok");
    expect(call).toHaveBeenCalledTimes(1);
  });

  it.each([["APIConnectionTimeoutError"], ["TimeoutError"]])(
    "counts a model attempt timeout (%s) as a failure while the run is not aborted",
    async (name) => {
      const { circuit, key } = setup();
      const signal = new AbortController().signal;

      await fail(circuit, key, named(name), signal);
      await fail(circuit, key, named(name), signal);

      expect(circuit.state(key)).toBe("open");
    },
  );

  it.each([["APIConnectionTimeoutError"], ["TimeoutError"], ["AbortError"]])(
    "does not count %s when the run's signal is aborted",
    async (name) => {
      const { circuit, key, transitions } = setup();
      const controller = new AbortController();
      controller.abort();

      await fail(circuit, key);
      expect(await fail(circuit, key, named(name), controller.signal)).toMatchObject({ name });
      await fail(circuit, key, withStatus(503), controller.signal);
      expect(circuit.state(key)).toBe("closed");

      // The count is still 1: neither raised nor reset by the aborted calls.
      await fail(circuit, key);
      expect(circuit.state(key)).toBe("open");
      expect(transitions).toEqual([{ label: LABEL, to: "open" }]);
    },
  );

  it("does not ask isFailure about an error caught after the run's signal was aborted", async () => {
    const isFailure = vi.fn(() => true);
    const { circuit, key } = setup({ isFailure, failureThreshold: 1 });
    const controller = new AbortController();

    await circuit
      .run(
        key,
        LABEL,
        async () => {
          controller.abort();
          throw withStatus(503);
        },
        { signal: controller.signal },
      )
      .catch(() => undefined);

    expect(isFailure).not.toHaveBeenCalled();
    expect(circuit.state(key)).toBe("closed");
  });

  it("does not count AbortError without a signal", async () => {
    const { circuit, key } = setup();

    await fail(circuit, key);
    await fail(circuit, key, named("AbortError"));
    expect(circuit.state(key)).toBe("closed");

    await fail(circuit, key);
    expect(circuit.state(key)).toBe("open");
  });

  it.each([400, 401, 403])("does not count an error with status %i", async (status) => {
    const { circuit, key } = setup();
    const error = withStatus(status);

    await fail(circuit, key);
    expect(await fail(circuit, key, error)).toBe(error);
    expect(circuit.state(key)).toBe("closed");

    // The count is still 1: neither raised nor reset by the 4xx.
    await fail(circuit, key);
    expect(circuit.state(key)).toBe("open");
  });

  it.each([429, 503])("counts an error with status %i", async (status) => {
    const { circuit, key } = setup();

    await fail(circuit, key, withStatus(status));
    await fail(circuit, key, withStatus(status));

    expect(circuit.state(key)).toBe("open");
  });

  it("uses isFailure from the options instead of the default", async () => {
    const { circuit, key } = setup({ isFailure: (error) => error === "bad" });

    await fail(circuit, key, withStatus(503));
    await fail(circuit, key, withStatus(503));
    expect(circuit.state(key)).toBe("closed");

    await fail(circuit, key, "bad");
    await fail(circuit, key, "bad");
    expect(circuit.state(key)).toBe("open");
  });

  it("stays half_open after a neutral probe result and makes the next call the probe", async () => {
    const { circuit, key, transitions, advance } = setup();
    await open(circuit, key);
    advance(1000);
    const unauthorized = withStatus(401);
    const aborted = new AbortController();
    aborted.abort();

    expect(await fail(circuit, key, unauthorized)).toBe(unauthorized);
    expect(circuit.state(key)).toBe("half_open");

    await fail(circuit, key, withStatus(503), aborted.signal);
    expect(circuit.state(key)).toBe("half_open");

    const call = vi.fn(async () => "ok");
    await expect(circuit.run(key, LABEL, call)).resolves.toBe("ok");
    expect(call).toHaveBeenCalledTimes(1);
    expect(circuit.state(key)).toBe("closed");
    expect(transitions).toEqual([
      { label: LABEL, to: "open" },
      { label: LABEL, to: "half_open" },
      { label: LABEL, to: "closed" },
    ]);
  });

  it("stays open when a call started in closed succeeds after the circuit opened", async () => {
    const { circuit, key, transitions } = setup();
    const slow = pending<string>();
    const running = circuit.run(key, LABEL, slow.call);
    await open(circuit, key);

    slow.resolve("late");

    await expect(running).resolves.toBe("late");
    expect(circuit.state(key)).toBe("open");
    expect(transitions).toEqual([{ label: LABEL, to: "open" }]);
    await expect(succeed(circuit, key)).rejects.toBeInstanceOf(CircuitOpenError);
  });

  it("keeps the opening time when a call started in closed fails after the circuit opened", async () => {
    const { circuit, key, transitions, advance } = setup();
    const slow = pending<string>();
    const running = circuit.run(key, LABEL, slow.call);
    await open(circuit, key);
    const late = withStatus(503);

    advance(500);
    slow.reject(late);
    await expect(running).rejects.toBe(late);
    expect(transitions).toEqual([{ label: LABEL, to: "open" }]);

    // 1000 ms after the opening, not after the late failure.
    advance(500);
    await expect(succeed(circuit, key)).resolves.toBe("ok");
    expect(circuit.state(key)).toBe("closed");
  });

  it("ignores a failure of a call started in closed that ends after a full cycle back to closed", async () => {
    const { circuit, key, transitions, advance } = setup({ failureThreshold: 1 });
    const slow = pending<string>();
    const running = circuit.run(key, LABEL, slow.call);

    await fail(circuit, key);
    expect(circuit.state(key)).toBe("open");
    advance(1000);
    await succeed(circuit, key);
    expect(circuit.state(key)).toBe("closed");

    const late = withStatus(503);
    slow.reject(late);
    await expect(running).rejects.toBe(late);

    expect(circuit.state(key)).toBe("closed");
    expect(transitions).toEqual([
      { label: LABEL, to: "open" },
      { label: LABEL, to: "half_open" },
      { label: LABEL, to: "closed" },
    ]);
  });

  it("does not release the probe when a call from an earlier period ends in half_open", async () => {
    const { circuit, key, advance } = setup();
    const slow = pending<string>();
    const running = circuit.run(key, LABEL, slow.call);
    await open(circuit, key);
    advance(1000);
    const probe = pending<string>();
    const probing = circuit.run(key, LABEL, probe.call);

    const late = withStatus(401);
    slow.reject(late);
    await expect(running).rejects.toBe(late);

    const second = vi.fn(async () => "second");
    await expect(circuit.run(key, LABEL, second)).rejects.toBeInstanceOf(CircuitOpenError);
    expect(second).not.toHaveBeenCalled();
    expect(circuit.state(key)).toBe("half_open");

    probe.resolve("ok");
    await expect(probing).resolves.toBe("ok");
    expect(circuit.state(key)).toBe("closed");
  });

  it("keeps a separate state per key", async () => {
    const { circuit, transitions } = setup();
    const primary = {};
    const fallback = {};

    await fail(circuit, primary);
    await fail(circuit, fallback);
    expect(circuit.state(primary)).toBe("closed");
    expect(circuit.state(fallback)).toBe("closed");

    await fail(circuit, primary);
    expect(circuit.state(primary)).toBe("open");
    expect(circuit.state(fallback)).toBe("closed");
    await expect(succeed(circuit, fallback)).resolves.toBe("ok");
    expect(transitions).toEqual([{ label: LABEL, to: "open" }]);
  });

  it("does not let an exception from onTransition change the result of run", async () => {
    const onTransition = vi.fn(() => {
      throw new Error("metrics down");
    });
    const { circuit, key, advance } = setup({ onTransition });
    const failure = withStatus(503);

    await fail(circuit, key);
    expect(await fail(circuit, key, failure)).toBe(failure);
    expect(circuit.state(key)).toBe("open");

    advance(1000);
    await expect(succeed(circuit, key)).resolves.toBe("ok");
    expect(circuit.state(key)).toBe("closed");
    expect(onTransition.mock.calls).toEqual([
      [{ label: LABEL, to: "open" }],
      [{ label: LABEL, to: "half_open" }],
      [{ label: LABEL, to: "closed" }],
    ]);
  });

  it("takes an exception from isFailure as a neutral result: the call's error goes on and the probe slot is free", async () => {
    let broken = false;
    const { circuit, key, advance, transitions } = setup({
      isFailure: (error) => {
        if (broken) throw new Error("predicate broke");
        return isModelFailure(error);
      },
    });
    await open(circuit, key);
    advance(1000);
    broken = true;
    const failure = withStatus(503);

    expect(await fail(circuit, key, failure)).toBe(failure);

    expect(circuit.state(key)).toBe("half_open");
    // The slot is free: the next call is the probe, not a CircuitOpenError.
    broken = false;
    await expect(succeed(circuit, key)).resolves.toBe("ok");
    expect(circuit.state(key)).toBe("closed");
    expect(transitions.map((t) => t.to)).toEqual(["open", "half_open", "closed"]);
  });

  it("takes an exception from isFailure in closed as a neutral result: the count stays", async () => {
    const { circuit, key } = setup({
      failureThreshold: 1,
      isFailure: () => {
        throw new Error("predicate broke");
      },
    });
    const failure = withStatus(503);

    expect(await fail(circuit, key, failure)).toBe(failure);

    expect(circuit.state(key)).toBe("closed");
  });

  it("lets a probe through when the clock went back before the opening time", async () => {
    const { circuit, key, advance, transitions } = setup();
    await open(circuit, key);
    // A wall clock set back an hour: the time since the opening is negative, not "less than openMs".
    advance(-3_600_000);
    const call = vi.fn(async () => "ok");

    await expect(circuit.run(key, LABEL, call)).resolves.toBe("ok");

    expect(call).toHaveBeenCalledTimes(1);
    expect(circuit.state(key)).toBe("closed");
    expect(transitions.map((t) => t.to)).toEqual(["open", "half_open", "closed"]);
  });
});

describe("isModelFailure", () => {
  it.each([
    ["status 429", withStatus(429)],
    ["status 500", withStatus(500)],
    ["APIConnectionError", named("APIConnectionError")],
    ["APIConnectionTimeoutError", named("APIConnectionTimeoutError")],
    ["TimeoutError", named("TimeoutError")],
  ])("is true for %s", (_case, error) => expect(isModelFailure(error)).toBe(true));

  it.each([
    ["status 400", withStatus(400)],
    ["status 401", withStatus(401)],
    ["status 403", withStatus(403)],
    ["AbortError", named("AbortError")],
    ["an unknown error", new Error("boom")],
  ])("is false for %s", (_case, error) => expect(isModelFailure(error)).toBe(false));
});

describe("circuitBreakerMiddleware", () => {
  type Wrap = NonNullable<ReturnType<typeof circuitBreakerMiddleware>["wrapModelCall"]>;
  type Handler = Parameters<Wrap>[1];

  /** A hand-built model request: the middleware reads only `model` and `runtime.signal`. */
  const requestWith = (model: object, signal?: AbortSignal) =>
    ({
      model,
      messages: [],
      state: { messages: [] },
      runtime: signal === undefined ? {} : { signal },
    }) as unknown as Parameters<Wrap>[0];

  function setupMiddleware() {
    const primary = fakeModel();
    const { circuit, transitions } = setup({ failureThreshold: 1 });
    const middleware = circuitBreakerMiddleware({
      circuit,
      labels: new Map<object, CircuitLabel>([[primary, "primary"]]),
    });
    const wrap = middleware.wrapModelCall;
    if (!wrap) throw new Error("wrapModelCall missing");
    return { primary, circuit, transitions, middleware, wrap };
  }

  const failing: Handler = () => {
    throw withStatus(503);
  };

  it("is named CircuitBreaker and has only wrapModelCall", () => {
    const { middleware } = setupMiddleware();
    expect(middleware.name).toBe("CircuitBreaker");
    expect(middleware.wrapToolCall).toBeUndefined();
    expect(middleware.beforeModel).toBeUndefined();
    expect(middleware.afterModel).toBeUndefined();
    expect(middleware.beforeAgent).toBeUndefined();
    expect(middleware.afterAgent).toBeUndefined();
  });

  it("returns the reply of the handler and passes the request on unchanged", async () => {
    const { primary, circuit, wrap } = setupMiddleware();
    const reply = new AIMessage("ok");
    const handler = vi.fn<Handler>(() => reply);
    const request = requestWith(primary);

    expect(await wrap(request, handler)).toBe(reply);
    expect(handler).toHaveBeenCalledExactlyOnceWith(request);
    expect(circuit.state(primary)).toBe("closed");
  });

  it("keys the circuit by request.model and takes the label from labels", async () => {
    const { primary, circuit, transitions, wrap } = setupMiddleware();

    await expect(
      Promise.resolve().then(() => wrap(requestWith(primary), failing)),
    ).rejects.toMatchObject({
      status: 503,
    });

    expect(circuit.state(primary)).toBe("open");
    expect(transitions).toEqual([{ label: "primary", to: "open" }]);

    const handler = vi.fn<Handler>(() => new AIMessage("ok"));
    await expect(
      Promise.resolve().then(() => wrap(requestWith(primary), handler)),
    ).rejects.toBeInstanceOf(CircuitOpenError);
    expect(handler).not.toHaveBeenCalled();
  });

  it('labels a model that is not in labels as "unknown" and keeps its own circuit', async () => {
    const { primary, circuit, transitions, wrap } = setupMiddleware();
    const other = fakeModel();

    await expect(
      Promise.resolve().then(() => wrap(requestWith(other), failing)),
    ).rejects.toMatchObject({
      status: 503,
    });

    expect(circuit.state(other)).toBe("open");
    expect(circuit.state(primary)).toBe("closed");
    expect(transitions).toEqual([{ label: "unknown", to: "open" }]);
  });

  it("passes the run's signal: a failure after the abort does not open the circuit", async () => {
    const { primary, circuit, transitions, wrap } = setupMiddleware();
    const controller = new AbortController();
    const handler: Handler = () => {
      controller.abort();
      throw withStatus(503);
    };

    await expect(
      Promise.resolve().then(() => wrap(requestWith(primary, controller.signal), handler)),
    ).rejects.toMatchObject({ status: 503 });

    expect(circuit.state(primary)).toBe("closed");
    expect(transitions).toEqual([]);
  });
});

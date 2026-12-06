import { AIMessage } from "@langchain/core/messages";
import { describe, expect, it, vi } from "vitest";
import { modelAttemptResetMiddleware } from "../../../src/middleware/model-attempt-reset.js";

type Wrap = NonNullable<ReturnType<typeof modelAttemptResetMiddleware>["wrapModelCall"]>;
type Handler = Parameters<Wrap>[1];

function wrapModelCall(): Wrap {
  const wrap = modelAttemptResetMiddleware().wrapModelCall;
  if (!wrap) throw new Error("wrapModelCall missing");
  return wrap;
}

/** A hand-built model request whose runtime has `writer` (a stream) or not (`invoke`). */
const requestWith = (writer?: (chunk: unknown) => void) =>
  ({
    messages: [],
    state: { messages: [] },
    runtime: writer === undefined ? {} : { writer },
  }) as unknown as Parameters<Wrap>[0];

describe("modelAttemptResetMiddleware", () => {
  it("is named ModelAttemptReset", () =>
    expect(modelAttemptResetMiddleware().name).toBe("ModelAttemptReset"));

  it("writes one model_retry per failed attempt and rethrows the same error", async () => {
    const writer = vi.fn();
    const wrap = wrapModelCall();
    const failure = Object.assign(new Error("503"), { status: 503 });
    const failing: Handler = () => {
      throw failure;
    };

    await expect(wrap(requestWith(writer), failing)).rejects.toBe(failure);
    await expect(wrap(requestWith(writer), failing)).rejects.toBe(failure);

    expect(writer.mock.calls).toEqual([[{ type: "model_retry" }], [{ type: "model_retry" }]]);
  });

  it("writes nothing and returns the reply unchanged when the attempt succeeds", async () => {
    const writer = vi.fn();
    const reply = new AIMessage("ok");
    const result = await wrapModelCall()(requestWith(writer), () => reply);
    expect(result).toBe(reply);
    expect(writer).not.toHaveBeenCalled();
  });

  it("rethrows without a writer (a run without a stream)", async () => {
    const failure = new Error("boom");
    await expect(
      wrapModelCall()(requestWith(), () => {
        throw failure;
      }),
    ).rejects.toBe(failure);
  });
});

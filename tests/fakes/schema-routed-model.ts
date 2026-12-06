import type { BaseLanguageModelInput } from "@langchain/core/language_models/base";
import {
  AIMessage,
  type StandardMessageStructure,
  type UsageMetadata,
} from "@langchain/core/messages";
import { type Runnable, RunnableLambda } from "@langchain/core/runnables";
import { FakeBuiltModel } from "@langchain/core/testing";
import { z } from "zod";

/**
 * `fakeModel()` whose `withStructuredOutput` answers by the schema's `meta` title, so one model
 * serves several structured calls of a run (`triage_classification`, `multi_query`,
 * `triage_draft`): `structuredResponse` of `fakeModel()` gives every schema the same value.
 * A title without a value throws, like an unparsable reply (multi-query then falls back to
 * `[query]`). Each structured call is recorded in `structuredCalls`.
 *
 * `hold()` makes the next structured calls wait until the returned release runs; `entered`
 * resolves when the first held call waits. With `usage(…)` set, every structured call also goes
 * through the chat model once with a reply carrying that `usage_metadata`, so `handleLLMEnd` of
 * the run's callbacks fires as with a real provider.
 */
export class SchemaRoutedModel extends FakeBuiltModel {
  readonly structuredCalls: string[] = [];
  readonly #values = new Map<string, Record<string, unknown>>();
  #usage: UsageMetadata | undefined;
  #gate: Promise<void> | undefined;
  #onEnter: (() => void) | undefined;

  /** Sets the value of structured calls with the schema title `title`. */
  answer(title: string, value: Record<string, unknown>): this {
    this.#values.set(title, value);
    return this;
  }

  usage(metadata: UsageMetadata | undefined): this {
    this.#usage = metadata;
    return this;
  }

  hold(): { entered: Promise<void>; release: () => void } {
    let release = () => {};
    this.#gate = new Promise<void>((resolve) => {
      release = () => {
        this.#gate = undefined;
        resolve();
      };
    });
    const entered = new Promise<void>((resolve) => {
      this.#onEnter = resolve;
    });
    return { entered, release };
  }

  constructor() {
    super();
    // An instance field, not an override: the base method is generic over its output and a
    // value looked up by title cannot type as that generic.
    this.withStructuredOutput = ((params: unknown) =>
      this.#structured(titleOf(params))) as FakeBuiltModel["withStructuredOutput"];
  }

  #structured(title: string): Runnable<BaseLanguageModelInput, Record<string, unknown>> {
    return RunnableLambda.from(async (input: BaseLanguageModelInput, config) => {
      this.structuredCalls.push(title);
      if (this.#gate !== undefined) {
        this.#onEnter?.();
        await this.#gate;
      }
      if (this.#usage !== undefined) {
        this.respond(
          new AIMessage<StandardMessageStructure>({ content: "{}", usage_metadata: this.#usage }),
        );
        await this.invoke(input, config);
      }
      const value = this.#values.get(title);
      if (value === undefined) throw new Error(`no structured value for ${title}`);
      return structuredClone(value);
    });
  }
}

function titleOf(params: unknown): string {
  if (params instanceof z.ZodType) return z.globalRegistry.get(params)?.title ?? "";
  return "";
}

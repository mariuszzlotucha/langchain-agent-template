import { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import { CallbackManager } from "@langchain/core/callbacks/manager";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { Serialized } from "@langchain/core/load/serializable";
import { type BaseMessage, ToolMessage } from "@langchain/core/messages";
import { fakeModel } from "@langchain/core/testing";
import { Command, MemorySaver } from "@langchain/langgraph";
import { afterEach, describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { buildSupportRunConfig } from "../../../src/agents/support/run-config.js";
import { SUPPORT_ANSWER_TOOL } from "../../../src/agents/support/support.schema.js";
import { type Core, createCore } from "../../../src/composition.js";
import { ROLES } from "../../../src/domain/identity.js";
import { buildTriageRunConfig } from "../../../src/graphs/ticket-triage/run-config.js";
import type { Tracing } from "../../../src/observability/langsmith.js";
import { createLogger } from "../../../src/observability/logger.js";
import { hmacId } from "../../../src/observability/redact.js";
import { supportRunVersions, triageRunVersions } from "../../../src/prompts/registry.js";
import { createStudioGraphs, studioDefaultContext } from "../../../src/studio/studio-graphs.js";
import { ToolContextSchema } from "../../../src/tools/tool-context.js";
import { TOOL_NAMES } from "../../../src/tools/tool-names.js";
import { CountingEmbeddings } from "../../fakes/counting-embeddings.js";
import { SchemaRoutedModel } from "../../fakes/schema-routed-model.js";
import { DEFAULT_KB_CHUNKS, StaticVectorIndex } from "../../fakes/static-vector-index.js";
import { RecordingCallbackHandler } from "../../support/recording-callbacks.js";
import { testEnv } from "../../support/test-env.js";

/** Not the schema default (`t1`): a ticket found proves the context took the tenant from the env. */
const TENANT = "studio-tenant";
const ENV = testEnv({ SEED_TENANT_ID: TENANT });
const THREAD = "thread-1";

type StudioGraphs = ReturnType<typeof createStudioGraphs>;
type Version = "v2" | "v3";

/** What a run adds to the options the dev server always sends. */
interface RunExtras {
  context?: Record<string, unknown>;
  callbacks?: BaseCallbackHandler[] | CallbackManager;
  metadata?: Record<string, unknown>;
  configurable?: Record<string, unknown>;
}

/**
 * Options of one run as the dev server builds them (`stream.mjs` of `@langchain/langgraph-api`):
 * always a context (`{}` when the run has none), the thread and its own metadata; callbacks only
 * when it adds a handler. No `recursionLimit`.
 */
const serverOptions = (extras: RunExtras = {}) => ({
  context: extras.context ?? {},
  configurable: { ...extras.configurable, thread_id: THREAD },
  metadata: { run_attempt: 1, langgraph_host: "self-hosted", ...extras.metadata },
  ...(extras.callbacks === undefined ? {} : { callbacks: extras.callbacks }),
});

const drain = async (events: AsyncIterable<unknown>): Promise<void> => {
  for await (const _event of events) {
    // The run is read from the checkpointer afterwards, like the dev server's thread state.
  }
};

type AgentInput = Parameters<StudioGraphs["supportAgent"]["invoke"]>[0];
type TriageInput = Parameters<StudioGraphs["ticketTriage"]["invoke"]>[0];

/** Runs the agent graph the way the dev server does: `streamEvents` on the exported graph. */
async function runAgent(
  agent: StudioGraphs["supportAgent"],
  version: Version,
  input: AgentInput,
  extras: RunExtras = {},
): Promise<void> {
  if (version === "v2") {
    await drain(agent.streamEvents(input, { version: "v2", ...serverOptions(extras) }));
  } else {
    await drain(await agent.streamEvents(input, { version: "v3", ...serverOptions(extras) }));
  }
}

async function runTriage(
  triage: StudioGraphs["ticketTriage"],
  version: Version,
  input: TriageInput,
  extras: RunExtras = {},
): Promise<void> {
  if (version === "v2") {
    await drain(triage.streamEvents(input, { version: "v2", ...serverOptions(extras) }));
  } else {
    await drain(await triage.streamEvents(input, { version: "v3", ...serverOptions(extras) }));
  }
}

const threadConfig = { configurable: { thread_id: THREAD } };

const userSays = (text: string) => ({ messages: [{ role: "user" as const, content: text }] });

const answer = (id = "final") => ({
  name: SUPPORT_ANSWER_TOOL,
  args: { answer: "Gotowe.", citations: [], needsHuman: false },
  id,
});

const ticketCall = (id: string) => ({
  name: TOOL_NAMES.getTicket,
  args: { ticketId: "T-1001" },
  id,
});

const refundCall = (id: string, amountMinor: number) => ({
  name: TOOL_NAMES.requestRefund,
  args: { ticketId: "T-1001", amountMinor, reason: "Uszkodzony towar" },
  id,
});

const classification = (category: string) => ({ category, priority: "normal", rationale: "test" });

/** Utility model of a triage run that drafts a reply; with `usage` every call is a chat model run. */
const triageModel = (category = "billing") =>
  new SchemaRoutedModel()
    .usage({ input_tokens: 10, output_tokens: 5, total_tokens: 15 })
    .answer("triage_classification", classification(category))
    .answer("triage_draft", { draftReply: "Masz 14 dni na zwrot. [S1]", citedSourceIds: ["S1"] });

const triageInput: TriageInput = { tenantId: TENANT, ticketId: "T-1001" };

/**
 * Text of a request under every metadata key the trace anonymizer skips (`METADATA_ID_KEYS`), as a
 * run could send it in its metadata or `configurable`.
 */
const RAW = "jan.kowalski@example.com";
const UNMASKED_KEYS = {
  requestId: RAW,
  tenantId: RAW,
  userIdHash: RAW,
  model: RAW,
  promptVersion: RAW,
  indexVersion: RAW,
};

const tracingWith = (callbacks: BaseCallbackHandler[]): Tracing => ({
  client: null,
  callbacks,
  flush: async () => {},
});

/**
 * A handler LangChain, the dev server and `createStudioGraphs` take for a LangSmith tracer: only
 * the name counts.
 */
class NamedTracer extends RecordingCallbackHandler {
  override name = "langchain_tracer";

  /** LangChain asks the handler with this name for the run tree of every node it enters. */
  getRunTreeWithTracingConfig(): undefined {
    return undefined;
  }
}

/** Records the name, tags and metadata the root run of a graph starts with. */
class RootRunRecorder extends BaseCallbackHandler {
  name = "root_run_recorder";
  readonly roots: Array<{
    runName: string | undefined;
    tags: string[];
    metadata: Record<string, unknown>;
  }> = [];

  constructor() {
    super({ _awaitHandler: true });
  }

  // The callback manager passes `parentRunId` fourth and `runName` eighth (`manager.js`).
  override handleChainStart(
    _chain: Serialized,
    _inputs: Record<string, unknown>,
    _runId: string,
    parentRunId?: string,
    tags?: string[],
    metadata?: Record<string, unknown>,
    _runType?: string,
    runName?: string,
  ): void {
    if (parentRunId === undefined) {
      this.roots.push({ runName, tags: tags ?? [], metadata: metadata ?? {} });
    }
  }
}

describe("studio graphs", () => {
  const cores: Core[] = [];

  afterEach(async () => {
    await Promise.all(cores.splice(0).map((core) => core.close()));
  });

  /**
   * Core as `src/studio.ts` builds it, with fake models, and the graphs prepared for Studio. The
   * dev server sets its own checkpointer on the loaded graph before every run (`load.mjs`).
   */
  async function studio(
    options: { agent?: BaseChatModel; utility?: BaseChatModel; tracing?: Tracing } = {},
  ) {
    const core = await createCore(ENV, {
      logger: createLogger({ LOG_LEVEL: "fatal" }),
      models: {
        agent: options.agent ?? fakeModel(),
        utility: options.utility ?? fakeModel(),
        summary: fakeModel(),
        fallback: null,
      },
      embeddings: new CountingEmbeddings(),
      vectorIndex: new StaticVectorIndex(DEFAULT_KB_CHUNKS),
      platformManagedPersistence: true,
      ...(options.tracing === undefined ? {} : { tracing: options.tracing }),
    });
    cores.push(core);
    const graphs = createStudioGraphs(core);
    graphs.supportAgent.checkpointer = new MemorySaver();
    graphs.ticketTriage.checkpointer = new MemorySaver();
    return { core, ...graphs };
  }

  const agentMessages = async (agent: StudioGraphs["supportAgent"]): Promise<BaseMessage[]> =>
    (await agent.getState(threadConfig)).values.messages ?? [];

  const toolText = (messages: BaseMessage[], toolCallId: string): string | undefined =>
    messages.find((m) => ToolMessage.isInstance(m) && m.tool_call_id === toolCallId)?.text;

  const pendingInterrupts = async (graph: StudioGraphs[keyof StudioGraphs]) =>
    (await graph.getState(threadConfig)).tasks.flatMap((task) => task.interrupts);

  const refundsOfSeedTicket = async (core: Core) =>
    (await core.tickets.findById(TENANT, "T-1001"))?.refunds ?? [];

  describe("studioDefaultContext", () => {
    it("gives the seed tenant, the studio user hash, no roles and a new request id per call", () => {
      const first = studioDefaultContext(ENV);
      const second = studioDefaultContext(ENV);

      expect(ToolContextSchema.parse(first)).toEqual(first);
      expect(first).toMatchObject({
        tenantId: TENANT,
        userIdHash: hmacId("studio", ENV.REDACTION_HMAC_SECRET),
        roles: [],
      });
      expect(first.requestId).toMatch(/^studio_/);
      expect(second.requestId).not.toBe(first.requestId);
    });
  });

  describe("support agent", () => {
    it.each(["v2", "v3"] as const)(
      "runs with the empty context of the dev server through streamEvents %s and reads the seed tenant's ticket",
      async (version) => {
        const model = fakeModel()
          .respondWithTools([ticketCall("c1")])
          .respondWithTools([answer()]);
        const { supportAgent } = await studio({ agent: model });

        await runAgent(supportAgent, version, userSays("Jaki jest status T-1001?"));

        const text = toolText(await agentMessages(supportAgent), "c1");
        expect(text).toContain('"id":"T-1001"');
        expect(text).toContain('"status":"open"');
        expect(model.callCount).toBe(2);
      },
    );

    it("rejects a refund with FORBIDDEN under the default context, which has no roles", async () => {
      const model = fakeModel()
        .respondWithTools([refundCall("r1", 5000)])
        .respondWithTools([answer()]);
      const { core, supportAgent } = await studio({ agent: model });

      await runAgent(supportAgent, "v2", userSays("Zwróć 50 zł za T-1001"));

      expect(await pendingInterrupts(supportAgent)).toEqual([]);
      expect(toolText(await agentMessages(supportAgent), "r1")).toBe(
        "REFUND_REJECTED reason=FORBIDDEN",
      );
      expect(await refundsOfSeedTicket(core)).toEqual([]);
    });

    it("executes the refund with roles from the run context and keeps the default tenant", async () => {
      const model = fakeModel()
        .respondWithTools([refundCall("r1", 5000)])
        .respondWithTools([answer()]);
      const { core, supportAgent } = await studio({ agent: model });

      await runAgent(supportAgent, "v2", userSays("Zwróć 50 zł za T-1001"), {
        context: { roles: [ROLES.supportAgent] },
      });

      expect(toolText(await agentMessages(supportAgent), "r1")).toBe(
        "REFUND_EXECUTED remaining=20000",
      );
      // The run context gave only the roles; the tenant still comes from the default context.
      expect(await refundsOfSeedTicket(core)).toEqual([
        expect.objectContaining({ amountMinor: 5000, approvedBy: "auto" }),
      ]);
    });

    it("drops interruptOn from the run context, so a refund above the limit still waits for approval", async () => {
      const model = fakeModel()
        .respondWithTools([refundCall("r1", 25000)])
        .respondWithTools([answer()]);
      const { core, supportAgent } = await studio({ agent: model });
      const context = {
        roles: [ROLES.supportAgent],
        interruptOn: { [TOOL_NAMES.requestRefund]: false },
      };

      await runAgent(supportAgent, "v2", userSays("Zwróć 250 zł za T-1001"), { context });

      expect(await pendingInterrupts(supportAgent)).toHaveLength(1);
      expect(toolText(await agentMessages(supportAgent), "r1")).toBeUndefined();
      expect(await refundsOfSeedTicket(core)).toEqual([]);

      await runAgent(supportAgent, "v2", new Command({ resume: { type: "approve" } }), { context });

      expect(await pendingInterrupts(supportAgent)).toEqual([]);
      expect(toolText(await agentMessages(supportAgent), "r1")).toBe("REFUND_EXECUTED remaining=0");
      expect(await refundsOfSeedTicket(core)).toEqual([
        expect.objectContaining({ amountMinor: 25000, approvedBy: "human" }),
      ]);
    });

    it("ends the run with a validation error when the run context does not match the schema", async () => {
      const model = fakeModel().respondWithTools([answer()]);
      const { supportAgent } = await studio({ agent: model });

      await expect(
        runAgent(supportAgent, "v2", userSays("hej"), { context: { tenantId: "not a segment!" } }),
      ).rejects.toBeInstanceOf(ZodError);

      expect(model.callCount).toBe(0);
    });

    it("labels the run like buildSupportRunConfig for the merged context", async () => {
      const recorder = new RootRunRecorder();
      const model = fakeModel().respondWithTools([answer()]);
      const { core, supportAgent } = await studio({
        agent: model,
        tracing: tracingWith([recorder]),
      });

      await runAgent(supportAgent, "v2", userSays("hej"));

      const [root] = recorder.roots;
      if (root === undefined) throw new Error("no root run recorded");
      const requestId = String(root.metadata.requestId);
      expect(requestId).toMatch(/^studio_/);
      const expected = buildSupportRunConfig({
        context: { ...studioDefaultContext(core.env), requestId },
        signal: new AbortController().signal,
        recursionLimit: core.env.RECURSION_LIMIT,
        callbacks: [],
        versions: supportRunVersions(core.env),
      });
      expect(root.runName).toBe(expected.runName);
      expect(root.tags.filter((tag) => tag !== "source:studio").sort()).toEqual(
        [...expected.tags].sort(),
      );
      expect(root.metadata).toMatchObject(expected.metadata);
    });

    it("takes requestId, tenantId and userIdHash of the run metadata from the merged context", async () => {
      const recorder = new RootRunRecorder();
      const model = fakeModel().respondWithTools([answer()]);
      const { supportAgent } = await studio({ agent: model, tracing: tracingWith([recorder]) });

      await runAgent(supportAgent, "v2", userSays("hej"), {
        context: { requestId: "req_from_run_0001" },
      });

      expect(recorder.roots[0]?.metadata).toMatchObject({
        requestId: "req_from_run_0001",
        tenantId: TENANT,
        userIdHash: hmacId("studio", ENV.REDACTION_HMAC_SECRET),
      });
      expect(recorder.roots[0]?.tags).toContain(`tenant:${TENANT}`);
    });

    it.each(["metadata", "configurable"] as const)(
      "never takes a metadata key the anonymizer skips from the run's %s",
      async (source) => {
        const recorder = new RootRunRecorder();
        const model = fakeModel().respondWithTools([answer()]);
        const { core, supportAgent } = await studio({
          agent: model,
          tracing: tracingWith([recorder]),
        });
        const versions = supportRunVersions(core.env);

        await runAgent(supportAgent, "v2", userSays("hej"), { [source]: UNMASKED_KEYS });

        const metadata = recorder.roots[0]?.metadata;
        expect(metadata).toMatchObject({
          tenantId: TENANT,
          userIdHash: hmacId("studio", ENV.REDACTION_HMAC_SECRET),
          model: versions.model,
          promptVersion: versions.prompt,
          indexVersion: versions.index,
          // The run's other metadata stays.
          run_attempt: 1,
        });
        expect(String(metadata?.requestId)).toMatch(/^studio_/);
        expect(JSON.stringify(metadata)).not.toContain(RAW);
      },
    );
  });

  describe("ticket triage", () => {
    it("labels the run like buildTriageRunConfig", async () => {
      const recorder = new RootRunRecorder();
      const { core, ticketTriage } = await studio({
        utility: triageModel(),
        tracing: tracingWith([recorder]),
      });

      await runTriage(ticketTriage, "v2", triageInput);

      const [root] = recorder.roots;
      if (root === undefined) throw new Error("no root run recorded");
      const expected = buildTriageRunConfig({
        tenantId: TENANT,
        ticketId: "T-1001",
        requestId: "req_12345678",
        signal: new AbortController().signal,
        callbacks: [],
        recursionLimit: core.env.RECURSION_LIMIT,
        versions: triageRunVersions(core.env),
      });
      expect(root.runName).toBe(expected.runName);
      // The API tags the tenant of the request; a Studio run has no caller, so no tenant tag.
      expect(root.tags.filter((tag) => tag !== "source:studio")).toEqual(
        expected.tags.filter((tag) => !tag.startsWith("tenant:")),
      );
      const { model, promptVersion, indexVersion } = expected.metadata;
      expect(root.metadata).toMatchObject({ model, promptVersion, indexVersion });
    });

    it.each(["metadata", "configurable"] as const)(
      "never takes a metadata key the anonymizer skips from the run's %s",
      async (source) => {
        const recorder = new RootRunRecorder();
        const { core, ticketTriage } = await studio({
          utility: triageModel(),
          tracing: tracingWith([recorder]),
        });
        const versions = triageRunVersions(core.env);

        await runTriage(ticketTriage, "v2", triageInput, { [source]: UNMASKED_KEYS });

        const metadata = recorder.roots[0]?.metadata;
        expect(metadata).toMatchObject({
          model: versions.model,
          promptVersion: versions.prompt,
          indexVersion: versions.index,
          run_attempt: 1,
        });
        // A Studio triage run has no caller: no ids at all, not the run's own.
        expect(metadata).not.toHaveProperty("requestId");
        expect(metadata).not.toHaveProperty("tenantId");
        expect(metadata).not.toHaveProperty("userIdHash");
        expect(JSON.stringify(metadata)).not.toContain(RAW);
      },
    );

    it.each(["v2", "v3"] as const)(
      "reaches an outcome through streamEvents %s",
      async (version) => {
        const { ticketTriage } = await studio({ utility: triageModel() });

        await runTriage(ticketTriage, version, triageInput);

        const { values } = await ticketTriage.getState(threadConfig);
        expect(values).toMatchObject({ outcome: "auto_replied", category: "billing" });
      },
    );

    it("stops an escalation on the interrupt and ends it with escalated after the resume", async () => {
      const { ticketTriage } = await studio({ utility: triageModel("refund") });

      await runTriage(ticketTriage, "v2", triageInput);

      const [pending] = await pendingInterrupts(ticketTriage);
      expect(pending?.value).toMatchObject({ type: "escalation", ticketId: "T-1001" });
      const interruptId = pending?.id ?? "";
      expect((await ticketTriage.getState(threadConfig)).values.outcome).toBeUndefined();

      await runTriage(
        ticketTriage,
        "v2",
        new Command({ resume: { interruptId, assignee: "lead_1", decidedBy: "studio" } }),
      );

      const { values } = await ticketTriage.getState(threadConfig);
      expect(values).toMatchObject({ outcome: "escalated", assignee: "lead_1" });
    });
  });

  describe("tracing", () => {
    /** One run of each graph with the given extras; both make at least one chat model run. */
    const runs = {
      "support agent": async (version: Version, tracing: Tracing, extras?: RunExtras) => {
        const model = fakeModel().respondWithTools([answer()]);
        const { supportAgent } = await studio({ agent: model, tracing });
        await runAgent(supportAgent, version, userSays("hej"), extras);
      },
      "ticket triage": async (version: Version, tracing: Tracing, extras?: RunExtras) => {
        const { ticketTriage } = await studio({ utility: triageModel(), tracing });
        await runTriage(ticketTriage, version, triageInput, extras);
      },
    };
    const cases = (["support agent", "ticket triage"] as const).flatMap((graph) =>
      (["v2", "v3"] as const).map((version) => ({ graph, version })),
    );

    it.each(cases)(
      "$graph $version: a run without callbacks goes to the core tracer",
      async ({ graph, version }) => {
        const coreHandler = new RecordingCallbackHandler();

        await runs[graph](version, tracingWith([coreHandler]));

        expect(coreHandler.starts.length).toBeGreaterThan(0);
      },
    );

    it.each(cases)(
      "$graph $version: drops a foreign langchain_tracer from the run callbacks",
      async ({ graph, version }) => {
        const coreHandler = new RecordingCallbackHandler();
        const foreign = new NamedTracer();

        await runs[graph](version, tracingWith([coreHandler]), { callbacks: [foreign] });

        expect(foreign.starts).toEqual([]);
        expect(coreHandler.starts.length).toBeGreaterThan(0);
      },
    );

    it.each(cases)(
      "$graph $version: keeps an ordinary handler of the run callbacks",
      async ({ graph, version }) => {
        const coreHandler = new RecordingCallbackHandler();
        const ordinary = new RecordingCallbackHandler();

        await runs[graph](version, tracingWith([coreHandler]), { callbacks: [ordinary] });

        expect(ordinary.starts.length).toBeGreaterThan(0);
        expect(coreHandler.starts.length).toBeGreaterThan(0);
      },
    );

    it.each(cases)(
      "$graph $version: traces through the core's langchain_tracer alone when the server adds its own",
      async ({ graph, version }) => {
        // As with LANGSMITH_TRACING=true and `configurable.langsmith_project`: two tracers by name.
        const coreTracer = new NamedTracer();
        const foreign = new NamedTracer();

        await runs[graph](version, tracingWith([coreTracer]), { callbacks: [foreign] });

        expect(foreign.starts).toEqual([]);
        expect(coreTracer.starts.length).toBeGreaterThan(0);
      },
    );

    it.each(cases)(
      "$graph $version: drops a foreign langchain_tracer from a CallbackManager and keeps the rest",
      async ({ graph, version }) => {
        const coreHandler = new RecordingCallbackHandler();
        const foreign = new NamedTracer();
        const ordinary = new RecordingCallbackHandler();
        const manager = new CallbackManager();
        manager.addHandler(foreign, true);
        manager.addHandler(ordinary, true);

        await runs[graph](version, tracingWith([coreHandler]), { callbacks: manager });

        expect(foreign.starts).toEqual([]);
        expect(ordinary.starts.length).toBeGreaterThan(0);
        expect(coreHandler.starts.length).toBeGreaterThan(0);
        // The run got a copy: the caller's manager is untouched.
        expect(manager.handlers).toEqual([foreign, ordinary]);
      },
    );
  });

  describe("static config", () => {
    it("pins the recursion limit, the studio tags and the builder on both graphs", async () => {
      const { core, supportAgent, ticketTriage } = await studio();
      const prompts = {
        supportAgent: supportRunVersions(core.env).prompt,
        ticketTriage: triageRunVersions(core.env).prompt,
      };

      for (const [key, graph] of Object.entries({ supportAgent, ticketTriage })) {
        expect(graph.config?.recursionLimit).toBe(core.env.RECURSION_LIMIT);
        expect(graph.config?.tags).toEqual(
          expect.arrayContaining([
            "source:studio",
            `prompt:${prompts[key as keyof typeof prompts]}`,
          ]),
        );
        // The dev server loads only a compiled graph: an object with `builder` (`load.utils.mjs`).
        expect(typeof graph.builder).toBe("object");
        expect(graph.builder).not.toBeNull();
      }
      expect(supportAgent.config?.tags).toContain("agent:support");
      expect(ticketTriage.config?.tags).toContain("graph:triage");
    });
  });
});

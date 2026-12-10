// Must stay the first import: `ApprovalsService` has Nest decorators.
import "reflect-metadata";
import { fakeModel } from "@langchain/core/testing";
import { afterEach, beforeAll, describe, expect, inject, it } from "vitest";
import { insertTickets } from "../../src/adapters/pg-ticket-repository.js";
import { seedTickets } from "../../src/adapters/seed-tickets.js";
import { getPendingApprovals } from "../../src/agents/support/approvals.js";
import { streamSupportAgent } from "../../src/agents/support/stream.js";
import { SUPPORT_ANSWER_TOOL } from "../../src/agents/support/support.schema.js";
import { ActiveRuns } from "../../src/api/common/active-runs.js";
import { ApprovalsService } from "../../src/api/conversations/approvals.service.js";
import { type Core, createCore } from "../../src/composition.js";
import type { Env } from "../../src/config/env.js";
import { type Identity, ROLES } from "../../src/domain/identity.js";
import { setupDatabase } from "../../src/memory/postgres.js";
import { threadIds } from "../../src/memory/thread-id.js";
import { createLogger } from "../../src/observability/logger.js";
import { supportRunVersions } from "../../src/prompts/registry.js";
import { refundIdFor } from "../../src/tools/request-refund.tool.js";
import { TOOL_NAMES } from "../../src/tools/tool-names.js";
import { RecordingMetrics } from "../fakes/recording-metrics.js";
import { testEnv } from "../support/test-env.js";
import { TEST_CONTEXT, TEST_IDENTITY, TEST_REQUEST_ID } from "../support/test-identity.js";
import { createTestDatabase } from "./support/postgres.js";

const CONVERSATION = "refund-restart";
const APPROVER: Identity = {
  ...TEST_IDENTITY,
  roles: [ROLES.supportAgent, ROLES.refundApprove],
};

describe("a refund approval across a core restart with PERSISTENCE=postgres", () => {
  let env: Env;
  const cores: Core[] = [];

  const newCore = async (model: ReturnType<typeof fakeModel>) => {
    const core = await createCore(env, {
      logger: createLogger({ LOG_LEVEL: "fatal" }),
      models: { agent: model, utility: fakeModel(), summary: fakeModel(), fallback: null },
    });
    cores.push(core);
    return core;
  };

  const poolOf = (core: Core) => {
    const { pool } = core.persistence;
    if (pool === null) throw new Error("core without a pool");
    return pool;
  };

  beforeAll(async () => {
    const databaseUrl = await createTestDatabase(inject("databaseUrl"));
    env = testEnv({
      PERSISTENCE: "postgres",
      DATABASE_URL: databaseUrl,
      DB_STATEMENT_TIMEOUT_MS: 5_000,
      LANGSMITH_TRACING: false,
    });
    // App migrations (`runMigrations`) plus the checkpointer and store tables.
    await setupDatabase({
      DATABASE_URL: databaseUrl,
      EMBEDDING_DIMENSIONS: env.EMBEDDING_DIMENSIONS,
      DB_STATEMENT_TIMEOUT_MS: 15_000,
    });
  });

  afterEach(async () => {
    await Promise.all(cores.splice(0).map((core) => core.close()));
  });

  it("executes exactly one refund after approve on a new core, and audits it in audit_events", async () => {
    const threadId = threadIds.conversation(TEST_IDENTITY, CONVERSATION);
    const first = await newCore(
      fakeModel().respondWithTools([
        {
          name: TOOL_NAMES.requestRefund,
          args: { ticketId: "T-1001", amountMinor: 25000, reason: "Podwójne obciążenie karty" },
          id: "r-restart",
        },
      ]),
    );
    await insertTickets(poolOf(first), seedTickets(TEST_IDENTITY.tenantId));
    await streamSupportAgent(
      {
        agent: first.conversationAgent,
        spec: first.env.MODEL,
        versions: supportRunVersions(first.env),
        usage: first.usage,
        callbacks: first.tracing.callbacks,
        logger: first.logger,
        metrics: new RecordingMetrics(),
        usageLedger: first.ports.usageLedger,
        clock: first.ports.clock,
        canary: first.promptCanary,
      },
      "Zwróć 250 zł dla T-1001, podwójne obciążenie",
      {
        signal: new AbortController().signal,
        recursionLimit: first.env.RECURSION_LIMIT,
        context: TEST_CONTEXT,
        threadId,
        onChunk: () => {},
      },
    );
    const [approval] = await getPendingApprovals(first.conversationAgent, {
      configurable: { thread_id: threadId },
    });
    if (approval === undefined) throw new Error("no pending approval");
    await first.close();

    const second = await newCore(
      fakeModel().respondWithTools([
        {
          name: SUPPORT_ANSWER_TOOL,
          args: { answer: "Zwrot został wykonany.", citations: [], needsHuman: false },
          id: "a-restart",
        },
      ]),
    );
    const service = new ApprovalsService(second, new ActiveRuns());

    const result = await service.decide(
      APPROVER,
      CONVERSATION,
      approval.interruptId,
      { type: "approve" },
      TEST_REQUEST_ID,
    );

    expect(result).toMatchObject({ status: "completed", final: { warnings: [] } });
    const pool = poolOf(second);
    const refunds = await pool.query<{ id: string; amount_minor: number; approved_by: string }>(
      "SELECT id, amount_minor, approved_by FROM ticket_refunds WHERE ticket_id = 'T-1001'",
    );
    expect(refunds.rows).toEqual([
      { id: refundIdFor(threadId, "r-restart"), amount_minor: 25000, approved_by: "human" },
    ]);
    const audit = await pool.query<{ type: string; decision: string | null }>(
      "SELECT type, details->>'decision' AS decision FROM audit_events WHERE subject_id = 'T-1001' ORDER BY id",
    );
    expect(audit.rows).toEqual([
      { type: "refund.executed", decision: null },
      { type: "approval.decided", decision: "approve" },
    ]);

    await expect(
      service.decide(
        APPROVER,
        CONVERSATION,
        approval.interruptId,
        { type: "approve" },
        TEST_REQUEST_ID,
      ),
    ).rejects.toMatchObject({ code: "NO_PENDING_APPROVAL" });
    const after = await pool.query("SELECT 1 FROM ticket_refunds WHERE ticket_id = 'T-1001'");
    expect(after.rowCount).toBe(1);
  });
});

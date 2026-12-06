import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { InMemoryAuditLog } from "../../../src/adapters/in-memory-audit-log.js";
import { InMemoryTicketRepository } from "../../../src/adapters/in-memory-ticket-repository.js";
import { APPROVAL_POLICY } from "../../../src/agents/support/approval-policy.js";
import { createSupportTools } from "../../../src/agents/support/support.tools.js";
import { createRefundWorkflow } from "../../../src/workflows/refund.workflow.js";
import { FixedClock } from "../../fakes/fixed-clock.js";
import { staticRetriever } from "../../support/kb-retriever.js";

/**
 * Arguments a pending approval saved by an older version must pass the tool schema of the current
 * one (task 11.24): the checkpoint keeps them and new code resumes them after a deploy.
 */
const FIXTURES_DIR = fileURLToPath(new URL("../../fixtures/pending-approvals", import.meta.url));

const FixtureSchema = z.object({
  tool: z.string(),
  version: z.number().int().positive(),
  args: z.record(z.string(), z.unknown()),
});

async function loadFixtures() {
  const files = (await readdir(FIXTURES_DIR)).filter((file) => file.endsWith(".json")).sort();
  return Promise.all(
    files.map(async (file) => ({
      file,
      ...FixtureSchema.parse(JSON.parse(await readFile(`${FIXTURES_DIR}/${file}`, "utf8"))),
    })),
  );
}

function agentTools() {
  const policy = { autoApproveLimitMinor: 10000, maxAmountMinor: 100000 };
  const tickets = new InMemoryTicketRepository([]);
  const refundWorkflow = createRefundWorkflow({
    tickets,
    audit: new InMemoryAuditLog(),
    clock: new FixedClock(),
    policy,
    onAuditError: () => {},
  });
  return createSupportTools({
    tickets,
    retriever: staticRetriever(),
    refund: {
      refundWorkflow,
      policy,
      untrustedToolNames: new Set(),
      callbacks: [],
      recursionLimit: 25,
    },
  });
}

describe("pending approval fixtures", () => {
  it("each fixture passes the schema of its tool", async () => {
    const tools = agentTools();
    const fixtures = await loadFixtures();
    expect(fixtures.length).toBeGreaterThan(0);
    for (const fixture of fixtures) {
      const tool = tools.find((candidate) => candidate.name === fixture.tool);
      if (tool === undefined) throw new Error(`${fixture.file}: no tool ${fixture.tool}`);
      const result = (tool.schema as z.ZodType).safeParse(fixture.args);
      expect(result.success, `${fixture.file}: ${result.error?.message}`).toBe(true);
    }
  });

  it("each tool of APPROVAL_POLICY has a fixture", async () => {
    const covered = new Set((await loadFixtures()).map((fixture) => fixture.tool));
    for (const toolName of Object.keys(APPROVAL_POLICY)) expect(covered).toContain(toolName);
  });
});

import "reflect-metadata";
import { isDeepStrictEqual } from "node:util";
import { HumanMessage } from "@langchain/core/messages";
import { type FakeBuiltModel, fakeModel } from "@langchain/core/testing";
import { Controller, Get, type Type } from "@nestjs/common";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrometheusMetrics } from "../../../src/adapters/prometheus-metrics.js";
import { AnyIdentity, RequireRole } from "../../../src/api/common/auth/access.decorator.js";
import { METRICS_ROUTE } from "../../../src/api/common/metrics/http-metrics.middleware.js";
import { ROLES } from "../../../src/domain/identity.js";
import { CountingEmbeddings } from "../../fakes/counting-embeddings.js";
import { SchemaRoutedModel } from "../../fakes/schema-routed-model.js";
import { DEFAULT_KB_CHUNKS, StaticVectorIndex } from "../../fakes/static-vector-index.js";
import { authHeaders } from "../../support/auth-headers.js";
import {
  type AccessTable,
  accessTableMismatches,
  crossTenantFixtureGaps,
  type ExpectedAccess,
  missingParamSamples,
  type NormalizedResponse,
  normalizeResponse,
  undeclaredRoutes,
} from "../../support/authz-matrix.js";
import { startTestApp, type TestApp } from "../../support/http-app.js";
import {
  answerCall,
  REFUND_MESSAGE,
  refundCall,
  triageClassification,
} from "../../support/model-replies.js";
import { type DiscoveredRoute, fillPath, routeKey } from "../../support/routes.js";
import { parseSse } from "../../support/sse.js";
import { TEST_IDENTITY } from "../../support/test-identity.js";

const METRICS_TOKEN = "m".repeat(32);
const ALL_ROLES: string[] = Object.values(ROLES);

/** The tenant that owns every fixture resource, and the tenant that asks for them. */
const OWNER_TENANT = TEST_IDENTITY.tenantId;
const OTHER_TENANT = "t2";

const SEND_MESSAGE = "POST /v1/conversations/:conversationId/messages";
const GET_CONVERSATION = "GET /v1/conversations/:conversationId";
const DECIDE = "POST /v1/conversations/:conversationId/approvals/:interruptId";
const TRIAGE = "POST /v1/tickets/:ticketId/triage";
const RESUME = "POST /v1/tickets/:ticketId/triage/resume";
const METRICS = `GET ${METRICS_ROUTE}`;

/**
 * The access table: who may call each route the app serves. Kept by hand and compared with the
 * declarations in the code both ways, so a new route, a removed route and a changed declaration
 * each need a change here. The columns below take the expected access from this table, never
 * from the metadata: a role changed in the code alone makes the matrix fail.
 */
const ACCESS: AccessTable = {
  "GET /v1/health": "public",
  "GET /v1/ready": "public",
  [METRICS]: "public",
  "GET /v1/me": "identity",
  "POST /v1/chat": ROLES.supportAgent,
  [SEND_MESSAGE]: ROLES.supportAgent,
  [GET_CONVERSATION]: ROLES.supportAgent,
  [DECIDE]: ROLES.supportAgent,
  [TRIAGE]: ROLES.supportAgent,
  [RESUME]: ROLES.supportLead,
};

/** A well-formed value for every path parameter, for requests refused before the handler. */
const SAMPLE_PARAMS: Readonly<Record<string, string>> = {
  conversationId: "mx-sample",
  interruptId: "0".repeat(32),
  ticketId: "T-1001",
};

const UNAUTHENTICATED: NormalizedResponse = {
  status: 401,
  body: { error: { code: "UNAUTHENTICATED", message: "Unauthenticated" } },
};
const FORBIDDEN: NormalizedResponse = {
  status: 403,
  body: { error: { code: "FORBIDDEN", message: "Forbidden" } },
};

/** Statuses of a refusal before the handler: with one of them a request never reached a resource. */
const REFUSED_BEFORE_HANDLER = [400, 401, 403, 429];

const isRole = (access: ExpectedAccess) => access !== "public" && access !== "identity";

/** A well-formed interrupt id other than `interruptId`. */
const anotherInterruptId = (interruptId: string) =>
  interruptId === "0".repeat(32) ? "1".repeat(32) : "0".repeat(32);

/** Texts of the user messages the model got in its last call. */
const lastUserTexts = (model: FakeBuiltModel) =>
  (model.calls.at(-1)?.messages ?? []).filter((m) => HumanMessage.isInstance(m)).map((m) => m.text);

/** A resource of tenant t1 behind one route with path parameters, and how t2 asks for it. */
type OwnedResource = {
  /** Ids of t1's resource: the path parameters of the route and the ids its body carries. */
  own: Record<string, string>;
  /** Ids of the same shape that no tenant has. */
  missing: Record<string, string>;
  /** Body of the request for `ids`; without it the request has no body. */
  body?: (ids: Record<string, string>) => unknown;
  /** Runs before each of the two compared requests, e.g. to queue the same model reply. */
  beforeRequest?: () => void;
  /** Checks one of the two compared responses and what the model got for it. */
  afterRequest?: (response: NormalizedResponse) => void;
  /** What t1 sees of its resource now. Fails when t1 does not see it: no fixture passes empty. */
  ownerView: () => Promise<unknown>;
};

/** Creates the resource of tenant t1 for one route. */
type CrossTenantFixture = () => Promise<OwnedResource>;

// No constructor injection: Vitest (esbuild) emits no decorator metadata.
@Controller("matrix-faulty")
class FaultyController {
  @Get("undeclared")
  undeclared() {
    return {};
  }

  @Get("no-row")
  @AnyIdentity()
  noRow() {
    return {};
  }

  @Get("other-role")
  @RequireRole(ROLES.supportLead)
  otherRole() {
    return {};
  }

  @Get("no-fixture/:conversationId")
  @AnyIdentity()
  noFixture() {
    return {};
  }

  @Get("no-sample/:orderId")
  @AnyIdentity()
  noSample() {
    return {};
  }
}

const FAULTY_UNDECLARED = "GET /v1/matrix-faulty/undeclared";
const FAULTY_NO_ROW = "GET /v1/matrix-faulty/no-row";
const FAULTY_OTHER_ROLE = "GET /v1/matrix-faulty/other-role";
const FAULTY_NO_FIXTURE = "GET /v1/matrix-faulty/no-fixture/:conversationId";
const FAULTY_NO_SAMPLE = "GET /v1/matrix-faulty/no-sample/:orderId";

// One handler under two paths: two router layers for one handler of the controller metadata.
@AnyIdentity()
@Controller("matrix-two-paths")
class TwoPathsController {
  @Get(["first", "second"])
  read() {
    return {};
  }
}

describe("authorization matrix", () => {
  let app: TestApp;
  let agent: FakeBuiltModel;
  let utility: SchemaRoutedModel;

  /** The app of the matrix; with `controllers`, the same app with extra test routes. */
  const start = async (controllers: Type[] = []) => {
    agent = fakeModel();
    utility = new SchemaRoutedModel()
      .answer("triage_classification", triageClassification("billing"))
      .answer("triage_draft", { draftReply: "Masz 14 dni na zwrot. [S1]", citedSourceIds: ["S1"] });
    app = await startTestApp({
      controllers,
      // The default 20 per minute is one counter for five routes; `METRICS_TOKEN` makes
      // `GET /metrics` exist.
      env: { RATE_LIMIT_PER_MINUTE: "100", METRICS_TOKEN },
      core: {
        models: { agent, utility },
        embeddings: new CountingEmbeddings(),
        vectorIndex: new StaticVectorIndex(DEFAULT_KB_CHUNKS),
        // An own registry, so `GET /metrics` renders and no other test file shares its counters.
        metrics: new PrometheusMetrics(),
      },
    });
  };

  /** Calls of both models, structured calls of the triage graph included. */
  const modelCalls = () => agent.callCount + utility.callCount + utility.structuredCalls.length;

  /** One request to `route` with `ids` as its path parameters. */
  const call = (
    route: DiscoveredRoute,
    ids: Readonly<Record<string, string>>,
    headers: Record<string, string>,
    body?: unknown,
  ) =>
    fetch(`${app.url}${fillPath(route.path, ids)}`, {
      method: route.method,
      headers: body === undefined ? headers : { "content-type": "application/json", ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  const normalized = async (res: Response, ids: Readonly<Record<string, string>>) =>
    normalizeResponse(
      { status: res.status, contentType: res.headers.get("content-type"), text: await res.text() },
      ids,
    );

  /**
   * The served routes whose row of the access table satisfies `wanted`. Every such row must have
   * its route, so a column never passes on fewer routes than the table lists.
   */
  const routesWith = (wanted: (access: ExpectedAccess) => boolean): DiscoveredRoute[] => {
    const routes = app.routes.filter((route) => {
      const row = ACCESS[routeKey(route)];
      return row !== undefined && wanted(row);
    });
    const rows = Object.entries(ACCESS).flatMap(([key, access]) => (wanted(access) ? [key] : []));
    expect(routes.map(routeKey).sort()).toEqual(rows.sort());
    return routes;
  };

  // Tenant t1 with every role, and tenant t2 with the same user id and every role: only the
  // tenant can keep t2 from t1's resources.
  const owner = () => authHeaders({ tenantId: OWNER_TENANT, roles: ALL_ROLES });
  const other = () => authHeaders({ tenantId: OTHER_TENANT, roles: ALL_ROLES });

  const sendAsOwner = (conversationId: string, message: string) =>
    fetch(`${app.url}/v1/conversations/${conversationId}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", ...owner() },
      body: JSON.stringify({ message }),
    });

  const triageAsOwner = (ticketId: string) =>
    fetch(`${app.url}/v1/tickets/${ticketId}/triage`, { method: "POST", headers: owner() });

  /** t1's view of its conversation through the API: the transcript and the pending approvals. */
  const conversationOfOwner = async (conversationId: string): Promise<unknown> => {
    const res = await fetch(`${app.url}/v1/conversations/${conversationId}`, { headers: owner() });
    expect(res.status).toBe(200);
    return res.json();
  };

  /** One answered turn of t1: a conversation with state. */
  const startConversation = async (conversationId: string) => {
    agent.respondWithTools([answerCall("Cześć Ola")]);
    const res = await sendAsOwner(conversationId, "Mam na imię Ola");
    expect(res.status).toBe(200);
    const events = parseSse(await res.text());
    expect(events.map((event) => event.event)).toEqual(["usage", "final", "done"]);
  };

  const OTHER_MESSAGE = "Kto tu był?";

  /**
   * One fixture per route with path parameters, each with ids of its own: a message of t2 creates
   * a thread of t2 under the same `conversationId`, so shared ids would change what the other
   * routes answer.
   */
  const FIXTURES: Readonly<Record<string, CrossTenantFixture>> = {
    [SEND_MESSAGE]: async () => {
      const conversationId = "mx-messages";
      await startConversation(conversationId);
      return {
        own: { conversationId },
        missing: { conversationId: "mx-messages-none" },
        body: () => ({ message: OTHER_MESSAGE }),
        // The same reply for both requests, so the streams differ only by what the thread held.
        beforeRequest: () => agent.respondWithTools([answerCall("Nie wiem.")]),
        afterRequest: (response) => {
          // No `error` event: it carries the request id in the stream.
          const events = response.body as Array<{ event: string }>;
          expect(response.status).toBe(200);
          expect(events.map((event) => event.event)).toEqual(["usage", "final", "done"]);
          // Nothing of t1's thread under the same conversationId reached the model.
          expect(lastUserTexts(agent)).toEqual([OTHER_MESSAGE]);
        },
        ownerView: () => conversationOfOwner(conversationId),
      };
    },

    [GET_CONVERSATION]: async () => {
      const conversationId = "mx-read";
      await startConversation(conversationId);
      return {
        own: { conversationId },
        missing: { conversationId: "mx-read-none" },
        ownerView: () => conversationOfOwner(conversationId),
      };
    },

    [DECIDE]: async () => {
      const conversationId = "mx-approval";
      // The reply of `proposeRefund` in approvals.test.ts: the turn waits on a refund of T-1001.
      agent.respondWithTools([refundCall(25000)]);
      const res = await sendAsOwner(conversationId, REFUND_MESSAGE);
      expect(res.status).toBe(200);
      const required = parseSse(await res.text()).find(
        (event) => event.event === "approval_required",
      );
      const interruptId = (required?.data as { interruptId?: string } | undefined)?.interruptId;
      if (interruptId === undefined) throw new Error("the turn does not wait on an approval");
      return {
        own: { conversationId, interruptId },
        missing: {
          conversationId: "mx-approval-none",
          interruptId: anotherInterruptId(interruptId),
        },
        body: () => ({ type: "approve" }),
        ownerView: async () => {
          const view = (await conversationOfOwner(conversationId)) as {
            pendingApprovals: Array<{ interruptId: string }>;
          };
          expect(view.pendingApprovals.map((approval) => approval.interruptId)).toEqual([
            interruptId,
          ]);
          return view;
        },
      };
    },

    [TRIAGE]: async () => {
      // A ticket of the seed, which belongs to t1 (`SEED_TENANT_ID`).
      const ticketId = "T-1001";
      return {
        own: { ticketId },
        missing: { ticketId: "T-9001" },
        ownerView: async () => {
          const ticket = await app.core.tickets.findById(OWNER_TENANT, ticketId);
          expect(ticket).not.toBeNull();
          return ticket;
        },
      };
    },

    [RESUME]: async () => {
      // T-1003, not T-1002: a closed ticket is `skipped` and never escalates.
      const ticketId = "T-1003";
      // The reply of `escalate` in triage.test.ts: a refund is escalated and waits for a lead.
      utility.answer("triage_classification", triageClassification("refund"));
      const res = await triageAsOwner(ticketId);
      expect(res.status).toBe(200);
      const escalated = (await res.json()) as { status: string; interruptId?: string };
      expect(escalated.status).toBe("awaiting_input");
      const { interruptId } = escalated;
      if (interruptId === undefined) throw new Error("the triage does not wait on an escalation");
      return {
        own: { ticketId, interruptId },
        missing: { ticketId: "T-9003", interruptId: anotherInterruptId(interruptId) },
        body: (ids) => ({ interruptId: ids.interruptId, assignee: "lead_1" }),
        ownerView: async () => {
          // The escalation still waits: the same interrupt again, without the model.
          const calls = modelCalls();
          const again = await triageAsOwner(ticketId);
          expect(again.status).toBe(200);
          const view: unknown = await again.json();
          expect(view).toMatchObject({ status: "awaiting_input", interruptId });
          expect(modelCalls()).toBe(calls);
          return view;
        },
      };
    },
  };

  /**
   * Runs `check` of the route `key`. A failure whose message does not name the route gets the
   * name in front, so every failure of a fixture says which route it is about.
   */
  const withRouteName = async (key: string, check: () => Promise<void>): Promise<void> => {
    try {
      await check();
    } catch (error) {
      if (error instanceof Error && !error.message.includes(key)) {
        error.message = `${key}: ${error.message}`;
      }
      throw error;
    }
  };

  describe("of the routes the app serves", () => {
    beforeAll(async () => {
      await start();
    });

    afterAll(async () => {
      await app?.close();
    });

    it("has an access declaration on every route", () => {
      expect(undeclaredRoutes(app.routes)).toEqual([]);
    });

    it("declares on every route the access of its row in the access table, and the table has no other row", () => {
      expect(accessTableMismatches(app.routes, ACCESS)).toEqual([]);
    });

    it("has a cross-tenant fixture for every route with a path parameter and a sample value for every parameter", () => {
      expect(crossTenantFixtureGaps(app.routes, FIXTURES)).toEqual([]);
      expect(missingParamSamples(app.routes, SAMPLE_PARAMS)).toEqual([]);
    });

    it("answers every public route without the API key and identity headers, and GET /metrics only to its scraper token", async () => {
      const failures: string[] = [];
      // The scraper token is not the API key: health and ready ignore it, `GET /metrics` needs it.
      const scraper = { authorization: `Bearer ${METRICS_TOKEN}` };
      for (const route of routesWith((access) => access === "public")) {
        const res = await call(route, SAMPLE_PARAMS, scraper);
        if (res.status !== 200) failures.push(`${routeKey(route)}: ${res.status}`);
        await res.text();
      }

      const metrics = app.routes.find((route) => routeKey(route) === METRICS);
      if (metrics === undefined) throw new Error(`${METRICS}: the app serves no such route`);
      const withoutToken: Array<[string, Record<string, string>]> = [
        ["without headers", {}],
        ["with the API key and an identity", owner()],
      ];
      for (const [variant, headers] of withoutToken) {
        const response = await normalized(await call(metrics, SAMPLE_PARAMS, headers), {});
        if (!isDeepStrictEqual(response, UNAUTHENTICATED)) {
          failures.push(`${METRICS} ${variant}: ${JSON.stringify(response)}`);
        }
      }
      expect(failures).toEqual([]);
    });

    it("answers 401 UNAUTHENTICATED with one body to every route that is not public, whatever part of the identity is missing", async () => {
      const { "x-tenant-id": _tenant, ...withoutTenant } = owner();
      const { "x-user-id": _user, ...withoutUser } = owner();
      const variants: Array<[string, Record<string, string>]> = [
        ["without headers", {}],
        ["with a wrong API key", authHeaders({ apiKey: "x".repeat(32), roles: ALL_ROLES })],
        ["without x-tenant-id", withoutTenant],
        ["without x-user-id", withoutUser],
      ];
      const failures: string[] = [];
      for (const route of routesWith((access) => access !== "public")) {
        for (const [variant, headers] of variants) {
          const response = await normalized(
            await call(route, SAMPLE_PARAMS, headers),
            SAMPLE_PARAMS,
          );
          if (!isDeepStrictEqual(response, UNAUTHENTICATED)) {
            failures.push(`${routeKey(route)} ${variant}: ${JSON.stringify(response)}`);
          }
        }
      }
      expect(failures).toEqual([]);
    });

    it("answers 403 FORBIDDEN to every route with a role, for an identity without roles and with every other role, without the model", async () => {
      const calls = modelCalls();
      const failures: string[] = [];
      for (const route of routesWith(isRole)) {
        const required = ACCESS[routeKey(route)];
        const identities: Array<[string, string[]]> = [
          ["without roles", []],
          [`with every role but ${required}`, ALL_ROLES.filter((role) => role !== required)],
        ];
        for (const [variant, roles] of identities) {
          const response = await normalized(
            await call(route, SAMPLE_PARAMS, authHeaders({ roles })),
            SAMPLE_PARAMS,
          );
          if (!isDeepStrictEqual(response, FORBIDDEN)) {
            failures.push(`${routeKey(route)} ${variant}: ${JSON.stringify(response)}`);
          }
        }
      }
      expect(failures).toEqual([]);
      expect(modelCalls()).toBe(calls);
    });
  });

  describe("of the routes with path parameters, each on an app of its own", () => {
    let idempotencyKeys = 0;

    // A fresh app and fresh model queues for every route: a reply that one fixture leaves
    // unused never reaches the next one, so a failure names the route it belongs to.
    beforeEach(async () => {
      await start();
    });

    afterEach(async () => {
      await app?.close();
    });

    it.each(Object.keys(FIXTURES))(
      "%s: answers tenant t2 for t1's ids as for ids nobody has, and t1 keeps its resource",
      (key) =>
        withRouteName(key, async () => {
          const route = app.routes.find((candidate) => routeKey(candidate) === key);
          const fixture = FIXTURES[key];
          if (route === undefined || fixture === undefined) {
            throw new Error(`${key}: the app serves no such route`);
          }
          const resource = await fixture();
          const before = await resource.ownerView();

          const asOther = async (ids: Record<string, string>) => {
            resource.beforeRequest?.();
            idempotencyKeys += 1;
            const res = await call(
              route,
              ids,
              { "idempotency-key": `mx-key-${idempotencyKeys}`, ...other() },
              resource.body?.(ids),
            );
            const response = await normalized(res, ids);
            // A request refused before the handler would compare two refusals, not two resources.
            expect(REFUSED_BEFORE_HANDLER, `${key}: status ${response.status}`).not.toContain(
              response.status,
            );
            resource.afterRequest?.(response);
            return response;
          };
          const foreign = await asOther(resource.own);
          const missing = await asOther(resource.missing);

          expect(foreign, `${key}: t2 with t1's ids against t2 with ids nobody has`).toEqual(
            missing,
          );
          expect(await resource.ownerView(), `${key}: t1's resource after t2's requests`).toEqual(
            before,
          );
        }),
    );
  });

  describe("rules on an app with faulty routes", () => {
    beforeAll(async () => {
      await start([FaultyController]);
    });

    afterAll(async () => {
      await app?.close();
    });

    // Rows and fixtures for every faulty route except the one whose fault is their absence.
    const table: AccessTable = {
      ...ACCESS,
      [FAULTY_UNDECLARED]: "identity",
      [FAULTY_OTHER_ROLE]: ROLES.supportAgent,
      [FAULTY_NO_FIXTURE]: "identity",
      [FAULTY_NO_SAMPLE]: "identity",
    };
    const fixtures = { ...FIXTURES, [FAULTY_NO_SAMPLE]: null };

    it("discovers the faulty routes next to the routes of the app", () => {
      expect(app.routes.map(routeKey).sort()).toEqual(
        [
          ...Object.keys(ACCESS),
          FAULTY_UNDECLARED,
          FAULTY_NO_ROW,
          FAULTY_OTHER_ROLE,
          FAULTY_NO_FIXTURE,
          FAULTY_NO_SAMPLE,
        ].sort(),
      );
      const noFixture = app.routes.find((route) => routeKey(route) === FAULTY_NO_FIXTURE);
      expect(noFixture).toEqual({
        method: "GET",
        path: "/v1/matrix-faulty/no-fixture/:conversationId",
        params: ["conversationId"],
        access: { kind: "identity" },
      });
    });

    it("names the route without an access declaration", () => {
      expect(undeclaredRoutes(app.routes)).toEqual([`${FAULTY_UNDECLARED}: no access declaration`]);
    });

    it("names the route without a row and the route that declares another role than its row", () => {
      expect(accessTableMismatches(app.routes, table)).toEqual([
        `${FAULTY_NO_ROW}: no row in the access table`,
        `${FAULTY_OTHER_ROLE}: declares ${ROLES.supportLead}, the access table says ${ROLES.supportAgent}`,
      ]);
    });

    it("names the row of the access table that has no route", () => {
      const gone = "DELETE /v1/matrix-faulty/gone";
      expect(
        accessTableMismatches(app.routes, {
          ...table,
          [FAULTY_NO_ROW]: "identity",
          [FAULTY_OTHER_ROLE]: ROLES.supportLead,
          [gone]: "identity",
        }),
      ).toEqual([`${gone}: a row of the access table without a route`]);
    });

    it("names the route with a path parameter that has no cross-tenant fixture, and the fixture without a route", () => {
      expect(crossTenantFixtureGaps(app.routes, fixtures)).toEqual([
        `${FAULTY_NO_FIXTURE}: path parameters without a cross-tenant fixture`,
      ]);
      const gone = "GET /v1/matrix-faulty/gone/:conversationId";
      expect(
        crossTenantFixtureGaps(app.routes, {
          ...fixtures,
          [FAULTY_NO_FIXTURE]: null,
          [gone]: null,
        }),
      ).toEqual([`${gone}: a cross-tenant fixture without a route`]);
    });

    it("names the route whose path parameter has no sample value", () => {
      expect(missingParamSamples(app.routes, SAMPLE_PARAMS)).toEqual([
        `${FAULTY_NO_SAMPLE}: no sample value for the path parameter orderId`,
      ]);
    });
  });

  describe("route discovery", () => {
    it("refuses an app whose controller metadata and router layers do not pair one to one, naming the handler", async () => {
      // The app starts: its routes are discovered on the first read, which throws.
      const twoPaths = await startTestApp({ controllers: [TwoPathsController] });
      let error: unknown;
      try {
        void twoPaths.routes;
      } catch (caught) {
        error = caught;
      } finally {
        await twoPaths.close();
      }
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toMatch(/TwoPathsController\.read: 1 in the controller/);
      expect((error as Error).message).toContain("/v1/matrix-two-paths/second");
    });
  });

  describe("normalizeResponse", () => {
    it("drops requestId and replaces the ids of the request with the names of their parameters", () => {
      const ids = { conversationId: "mx-1", interruptId: "a".repeat(32) };
      expect(
        normalizeResponse(
          {
            status: 409,
            contentType: "application/json; charset=utf-8",
            text: JSON.stringify({
              error: { code: "X", message: `no ${"a".repeat(32)} in mx-1`, requestId: "req_1" },
            }),
          },
          ids,
        ),
      ).toEqual({
        status: 409,
        body: { error: { code: "X", message: "no :interruptId in :conversationId" } },
      });
    });

    it("parses an SSE body into events, without the requestId of an error event", () => {
      const text =
        'id: 1\nevent: error\ndata: {"code":"INTERNAL","requestId":"req_2"}\n\n' +
        "id: 2\nevent: done\ndata: {}\n\n";
      expect(
        normalizeResponse({ status: 200, contentType: "text/event-stream", text }, {}),
      ).toEqual({
        status: 200,
        body: [
          { event: "error", id: 1, data: { code: "INTERNAL" } },
          { event: "done", id: 2, data: {} },
        ],
      });
    });
  });
});

import type { RouteAccess } from "../../src/api/common/auth/access.decorator.js";
import type { Role } from "../../src/domain/identity.js";
import { type DiscoveredRoute, routeKey } from "./routes.js";
import { parseSse } from "./sse.js";

/** The access one row of an access table expects: `public`, `identity` or the required role. */
export type ExpectedAccess = "public" | "identity" | Role;

/** Expected access by route name (`"METHOD /path"`, see `routeKey`). */
export type AccessTable = Readonly<Record<string, ExpectedAccess>>;

const declaredAccess = (access: RouteAccess): ExpectedAccess =>
  access.kind === "role" ? access.role : access.kind;

// The rules of the authorization matrix. Each takes the discovered routes and returns its
// findings, one text per finding that starts with the route name; an empty list is a pass. They
// are functions, apart from the tables of a test, so a test can run them on an app with faulty
// routes and show that each one finds its fault.

/** Routes without an access declaration: `RolesGuard` answers them 500 to any identity. */
export function undeclaredRoutes(routes: readonly DiscoveredRoute[]): string[] {
  return routes
    .filter((route) => route.access === undefined)
    .map((route) => `${routeKey(route)}: no access declaration`);
}

/**
 * Differences between the routes and `table`, both ways: a route without a row, a route that
 * declares another access than its row, and a row without a route. A route without a declaration
 * is the finding of `undeclaredRoutes`: here it only needs its row.
 */
export function accessTableMismatches(
  routes: readonly DiscoveredRoute[],
  table: AccessTable,
): string[] {
  const findings: string[] = [];
  const served = new Set<string>();
  for (const route of routes) {
    const key = routeKey(route);
    served.add(key);
    const row = table[key];
    if (row === undefined) {
      findings.push(`${key}: no row in the access table`);
    } else if (route.access !== undefined && declaredAccess(route.access) !== row) {
      findings.push(
        `${key}: declares ${declaredAccess(route.access)}, the access table says ${row}`,
      );
    }
  }
  for (const key of Object.keys(table)) {
    if (!served.has(key)) findings.push(`${key}: a row of the access table without a route`);
  }
  return findings;
}

/**
 * Routes with a path parameter that have no cross-tenant fixture in `fixtures` (keyed by route
 * name), and fixtures whose route the app does not serve.
 */
export function crossTenantFixtureGaps(
  routes: readonly DiscoveredRoute[],
  fixtures: Readonly<Record<string, unknown>>,
): string[] {
  const findings: string[] = [];
  const served = new Set<string>();
  for (const route of routes) {
    const key = routeKey(route);
    served.add(key);
    if (route.params.length > 0 && !Object.hasOwn(fixtures, key)) {
      findings.push(`${key}: path parameters without a cross-tenant fixture`);
    }
  }
  for (const key of Object.keys(fixtures)) {
    if (!served.has(key)) findings.push(`${key}: a cross-tenant fixture without a route`);
  }
  return findings;
}

/** Path parameters without a value in `samples` (keyed by parameter name), per route. */
export function missingParamSamples(
  routes: readonly DiscoveredRoute[],
  samples: Readonly<Record<string, string>>,
): string[] {
  return routes.flatMap((route) =>
    route.params
      .filter((param) => !Object.hasOwn(samples, param))
      .map((param) => `${routeKey(route)}: no sample value for the path parameter ${param}`),
  );
}

/** A response reduced to what two requests for different ids can be compared by. */
export type NormalizedResponse = { status: number; body: unknown };

function scrub(value: unknown, markers: ReadonlyArray<readonly [string, string]>): unknown {
  if (typeof value === "string") {
    return markers.reduce((text, [id, marker]) => text.replaceAll(id, marker), value);
  }
  if (Array.isArray(value)) return value.map((item) => scrub(item, markers));
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => key !== "requestId")
        .map(([key, item]) => [key, scrub(item, markers)]),
    );
  }
  return value;
}

/**
 * The status and the body of a response without what differs between two requests by design:
 * every `requestId` is dropped, and each value of `ids` (the ids the request carried, by
 * parameter name) becomes `:<name>` wherever a text of the body repeats it. A JSON body is
 * parsed, an SSE body becomes its events (`parseSse`), any other body stays text.
 */
export function normalizeResponse(
  response: { status: number; contentType: string | null; text: string },
  ids: Readonly<Record<string, string>>,
): NormalizedResponse {
  const { status, text } = response;
  const contentType = response.contentType ?? "";
  let body: unknown = text;
  if (contentType.startsWith("application/json") && text !== "") body = JSON.parse(text);
  else if (contentType.startsWith("text/event-stream")) body = parseSse(text);
  // Longer ids first, so an id that contains another one is replaced whole.
  const markers = Object.entries(ids)
    .map(([name, id]) => [id, `:${name}`] as const)
    .sort(([a], [b]) => b.length - a.length);
  return { status, body: scrub(body, markers) };
}

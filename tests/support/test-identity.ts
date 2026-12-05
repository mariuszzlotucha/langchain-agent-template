import { type Identity, ROLES } from "../../src/domain/identity.js";
import { hmacId } from "../../src/observability/redact.js";
import { type ToolContext, toolContextFor } from "../../src/tools/tool-context.js";
import { testEnv } from "./test-env.js";

/** Fixed request id of the test context; matches the request id pattern. */
export const TEST_REQUEST_ID = "req_test_0001";

/** Identity the guard builds from the default `authHeaders()`. */
export const TEST_IDENTITY: Identity = {
  tenantId: "t1",
  userId: "u1",
  userIdHash: hmacId("u1", testEnv().REDACTION_HMAC_SECRET),
  roles: [ROLES.supportAgent],
};

export const TEST_CONTEXT: ToolContext = toolContextFor(TEST_IDENTITY, TEST_REQUEST_ID);

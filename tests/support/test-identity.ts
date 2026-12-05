import { demoToolContext, type ToolContext } from "../../src/tools/tool-context.js";

/** Fixed request id of the test context; matches the request id pattern. */
export const TEST_REQUEST_ID = "req_test_0001";

export const TEST_CONTEXT: ToolContext = demoToolContext("t1", TEST_REQUEST_ID);

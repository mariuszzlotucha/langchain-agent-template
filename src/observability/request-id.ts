/**
 * Request id accepted from `x-request-id` and carried in the run context and trace metadata.
 * `randomUUID()` matches it, so a generated id always passes.
 */
export const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

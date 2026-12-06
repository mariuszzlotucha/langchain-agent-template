import {
  type CallHandler,
  type ExecutionContext,
  Inject,
  Injectable,
  type NestInterceptor,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { catchError, finalize, mergeMap, type Observable, of } from "rxjs";
import type { Core } from "../../../composition.js";
import { AppError } from "../../../errors/app-error.js";
import { CORE } from "../../tokens.js";
import { requestHash } from "./request-hash.js";
import "../auth/request-identity.js";

/** Format of the `idempotency-key` header: 8 to 128 characters, URL-safe. */
const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{8,128}$/;

/**
 * Runs a write once per `(tenantId, idempotency-key)` (task 7.3). Use it with
 * `@UseInterceptors(IdempotencyInterceptor)` on a route behind the global guard, which sets
 * `request.identity` before interceptors run. A repeat with the same key and request gets the
 * stored response without the handler. The route's own status (`@HttpCode` or the method's
 * default) is sent on a replay; it is the stored one, because the hash covers method and path.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(@Inject(CORE) private readonly core: Core) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();

    const key = request.header("idempotency-key");
    if (key === undefined || !IDEMPOTENCY_KEY.test(key)) {
      throw new AppError("VALIDATION_FAILED", "Invalid input", { header: "idempotency-key" });
    }
    const tenantId = request.identity?.tenantId;
    if (tenantId === undefined) {
      // A `@Public()` route has no identity: a wiring error, not a client error.
      throw new Error("IdempotencyInterceptor needs request.identity from the guard");
    }

    const store = this.core.ports.idempotency;
    const hash = requestHash(request.method, request.originalUrl, request.body);
    const begun = await store.begin(tenantId, key, hash);
    switch (begun.kind) {
      case "in_progress":
        throw new AppError("IDEMPOTENCY_IN_PROGRESS", "Request with this key is in progress");
      case "mismatch":
        throw new AppError("IDEMPOTENCY_KEY_REUSED", "Key was used with another request");
      case "completed":
        response.status(begun.statusCode);
        return of(begun.response);
      case "new":
        return this.runOnce(next, tenantId, key, response);
    }
  }

  /**
   * The handler's result goes to `complete`. An error frees the key with `abandon` before it
   * goes on, so a retry after the error response runs the handler again. An unsubscribe before
   * any result (client gone) frees the key too, without waiting.
   */
  private runOnce(
    next: CallHandler,
    tenantId: string,
    key: string,
    response: Response,
  ): Observable<unknown> {
    const store = this.core.ports.idempotency;
    let settled = false;
    return next.handle().pipe(
      mergeMap(async (body: unknown) => {
        await store.complete(tenantId, key, response.statusCode, body);
        settled = true;
        return body;
      }),
      catchError(async (error: unknown) => {
        settled = true;
        await this.abandon(tenantId, key);
        throw error;
      }),
      finalize(() => {
        if (!settled) void this.abandon(tenantId, key);
      }),
    );
  }

  /** A failed `abandon` is only logged: the key then waits for its TTL. */
  private async abandon(tenantId: string, key: string): Promise<void> {
    try {
      await this.core.ports.idempotency.abandon(tenantId, key);
    } catch (error) {
      this.core.logger.warn({ err: error }, "idempotency abandon failed");
    }
  }
}

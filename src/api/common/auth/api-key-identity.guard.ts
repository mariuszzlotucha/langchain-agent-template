import { createHash, timingSafeEqual } from "node:crypto";
import { type CanActivate, type ExecutionContext, Inject, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import type { Core } from "../../../composition.js";
import { type Identity, MAX_ROLES } from "../../../domain/identity.js";
import { AppError } from "../../../errors/app-error.js";
import { ID_SEGMENT } from "../../../memory/thread-id.js";
import { hmacId } from "../../../observability/redact.js";
import { CORE } from "../../tokens.js";
import { IS_PUBLIC } from "./public.decorator.js";
import "./request-identity.js";

const ROLE = /^[a-z]+:[a-z]+$/;

/** RFC 7235: the auth scheme name is case-insensitive. */
const BEARER = /^Bearer /i;

/** One error for every failure, so the response does not tell which check failed. */
const unauthenticated = () => new AppError("UNAUTHENTICATED", "Unauthenticated");

const sha256 = (value: string): Buffer => createHash("sha256").update(value).digest();

/**
 * Global guard: `authorization: Bearer <API_KEY>` plus `x-tenant-id`, `x-user-id` and optional
 * `x-user-roles` (comma-separated). Sets `request.identity`. Routes with `@Public()` skip it.
 * The template trusts identity headers from a caller that holds the key (a backend in front of
 * this service). A target application replaces this guard with its own (e.g. JWT) that sets
 * `request.identity` the same way.
 */
@Injectable()
export class ApiKeyIdentityGuard implements CanActivate {
  /** Hashed once: compared with `timingSafeEqual` on equal-length digests. */
  private readonly apiKeyDigest: Buffer;

  constructor(
    @Inject(CORE) private readonly core: Core,
    @Inject(Reflector) private readonly reflector: Reflector,
  ) {
    this.apiKeyDigest = sha256(core.env.API_KEY);
  }

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic === true) return true;

    const request = context.switchToHttp().getRequest<Request>();
    this.checkApiKey(request.headers.authorization);
    request.identity = this.readIdentity(request);
    return true;
  }

  private checkApiKey(header: string | undefined): void {
    if (header === undefined || !BEARER.test(header)) throw unauthenticated();
    const key = header.slice("Bearer ".length);
    // Digests of both values: equal lengths, so neither a throw nor timing reveals the key length.
    if (!timingSafeEqual(sha256(key), this.apiKeyDigest)) throw unauthenticated();
  }

  private readIdentity(request: Request): Identity {
    const tenantId = request.header("x-tenant-id");
    const userId = request.header("x-user-id");
    if (tenantId === undefined || !ID_SEGMENT.test(tenantId)) throw unauthenticated();
    if (userId === undefined || !ID_SEGMENT.test(userId)) throw unauthenticated();

    // Strict on purpose: an empty item (e.g. a trailing comma) fails the pattern and gives 401,
    // so a malformed list never silently loses a role. Duplicates are harmless for `hasRole`.
    const rawRoles = request.header("x-user-roles")?.trim() ?? "";
    const roles = rawRoles === "" ? [] : rawRoles.split(",").map((role) => role.trim());
    if (!roles.every((role) => ROLE.test(role))) throw unauthenticated();
    // The tool context accepts at most `MAX_ROLES`; more would fail later as a server error.
    if (roles.length > MAX_ROLES) throw unauthenticated();

    return {
      tenantId,
      userId,
      userIdHash: hmacId(userId, this.core.env.REDACTION_HMAC_SECRET),
      roles,
    };
  }
}

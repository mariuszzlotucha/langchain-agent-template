import { Controller, Get } from "@nestjs/common";
import type { Identity } from "../../domain/identity.js";
import { CurrentIdentity } from "../common/auth/current-identity.decorator.js";

export interface MeResponse {
  tenantId: string;
  userIdHash: string;
  roles: readonly string[];
}

/** Diagnostic endpoint: shows the identity the guard built. Never returns the raw user id. */
@Controller("me")
export class MeController {
  @Get()
  me(@CurrentIdentity() identity: Identity): MeResponse {
    return { tenantId: identity.tenantId, userIdHash: identity.userIdHash, roles: identity.roles };
  }
}

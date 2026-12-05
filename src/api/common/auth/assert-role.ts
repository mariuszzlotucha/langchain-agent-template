import { hasRole, type Identity } from "../../../domain/identity.js";
import { AppError } from "../../../errors/app-error.js";

/** Throws `FORBIDDEN` (403) when the identity lacks the role. */
export function assertRole(identity: Identity, role: string): void {
  if (!hasRole(identity, role)) throw new AppError("FORBIDDEN", "Forbidden");
}

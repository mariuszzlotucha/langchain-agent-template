import type { Identity } from "../../../domain/identity.js";

// Declaration merging: the guard sets `request.identity` on Express requests.
declare module "express-serve-static-core" {
  interface Request {
    identity?: Identity;
  }
}

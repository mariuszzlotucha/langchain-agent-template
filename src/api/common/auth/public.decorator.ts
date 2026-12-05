import { SetMetadata } from "@nestjs/common";

/** Metadata key read by `ApiKeyIdentityGuard`. */
export const IS_PUBLIC = "isPublic";

/** Marks a controller or handler as reachable without the API key and identity headers. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

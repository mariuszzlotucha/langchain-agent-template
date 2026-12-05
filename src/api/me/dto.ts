/** `GET /v1/me` response: the identity the guard built, without the raw user id. */
export interface MeResponse {
  tenantId: string;
  userIdHash: string;
  roles: readonly string[];
}

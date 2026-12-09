import { Controller, Get, Headers, Inject, Res } from "@nestjs/common";
import type { Response } from "express";
import type { Core } from "../../composition.js";
import { AppError } from "../../errors/app-error.js";
import { Public } from "../common/auth/access.decorator.js";
import { timingSafeEqualText } from "../common/auth/safe-compare.js";
import { CORE } from "../tokens.js";

/** RFC 7235: the auth scheme name is case-insensitive. */
const BEARER = /^Bearer /i;

/**
 * Prometheus scrape outside the `v1` prefix. `@Public()` for the API key guard: the scraper sends
 * `authorization: Bearer <METRICS_TOKEN>`, so a worker's API key never opens the metrics and the
 * scraper never needs the API key. Without `METRICS_TOKEN`, or with a metrics port that cannot
 * render, the endpoint does not exist (404).
 */
@Public()
@Controller()
export class MetricsController {
  constructor(@Inject(CORE) private readonly core: Core) {}

  @Get("metrics")
  async metrics(
    @Headers("authorization") authorization: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<string> {
    const token = this.core.env.METRICS_TOKEN;
    const { metrics } = this.core.ports;
    if (token === undefined || metrics.render === undefined)
      throw new AppError("NOT_FOUND", "Not found");
    if (authorization === undefined || !BEARER.test(authorization))
      throw new AppError("UNAUTHENTICATED", "Unauthenticated");
    if (!timingSafeEqualText(authorization.slice("Bearer ".length), token))
      throw new AppError("UNAUTHENTICATED", "Unauthenticated");

    const { contentType, body } = await metrics.render();
    res.setHeader("content-type", contentType);
    return body;
  }
}

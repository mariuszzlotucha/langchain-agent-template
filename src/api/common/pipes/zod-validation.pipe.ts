import type { PipeTransform } from "@nestjs/common";
import type { z } from "zod";
import { toAppError } from "../../../errors/app-error.js";

/** Validates a body or parameter; a failure becomes `VALIDATION_FAILED` with `details.paths`. */
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: z.ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (!result.success) throw toAppError(result.error);
    return result.data;
  }
}

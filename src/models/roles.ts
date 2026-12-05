import type { Env } from "../config/env.js";

/** Model roles configured in env. `judge` is built by the evals, not by the core. */
export type ModelRole = "main" | "summary" | "fallback" | "judge";

export interface ModelRoleSettings {
  spec: string;
  maxTokens: number;
  timeoutMs: number;
}

/** Spec, token limit and timeout of a role. `null` only for `fallback` without FALLBACK_MODEL. */
export function modelRoleSettings(
  env: Env,
  role: Exclude<ModelRole, "fallback">,
): ModelRoleSettings;
export function modelRoleSettings(env: Env, role: ModelRole): ModelRoleSettings | null;
export function modelRoleSettings(env: Env, role: ModelRole): ModelRoleSettings | null {
  switch (role) {
    case "main":
      return { spec: env.MODEL, maxTokens: env.MODEL_MAX_TOKENS, timeoutMs: env.MODEL_TIMEOUT_MS };
    case "summary":
      return {
        spec: env.SUMMARY_MODEL,
        maxTokens: env.SUMMARY_MAX_TOKENS,
        timeoutMs: env.SUMMARY_TIMEOUT_MS,
      };
    case "fallback":
      return env.FALLBACK_MODEL === undefined
        ? null
        : {
            spec: env.FALLBACK_MODEL,
            maxTokens: env.FALLBACK_MAX_TOKENS,
            timeoutMs: env.FALLBACK_TIMEOUT_MS,
          };
    case "judge":
      return {
        spec: env.JUDGE_MODEL,
        maxTokens: env.JUDGE_MAX_TOKENS,
        timeoutMs: env.JUDGE_TIMEOUT_MS,
      };
  }
}

/**
 * Calls MODEL once and EMBEDDING_MODEL once through `core`, then prints what came back.
 * Run with `npm run model:check`. Exit code 1 on any error or a wrong vector length.
 * Talks to providers only through `core`: no provider package is imported here.
 */
import { type Core, createCore } from "../src/composition.js";
import { ConfigError, loadEnv } from "../src/config/env.js";
import { redactKeys } from "./redact-keys.js";

const API_KEY_VARS = ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "OPENROUTER_API_KEY"] as const;

/** Configured provider keys, read from `process.env` in one place. */
function configuredKeys(): Record<string, string | undefined> {
  return Object.fromEntries(API_KEY_VARS.map((name) => [name, process.env[name]]));
}

function redact(text: string): string {
  return redactKeys(text, configuredKeys());
}

/** Only the error name and message: the full error may carry request headers. */
function describeError(error: unknown): string {
  if (error instanceof Error) return redact(`${error.name}: ${error.message}`);
  return "Unknown error";
}

function print(label: string, value: unknown): void {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  process.stdout.write(`${label}: ${redact(text ?? String(value))}\n`);
}

async function main(): Promise<void> {
  let core: Core | undefined;
  try {
    const env = loadEnv(process.env);
    core = await createCore(env);

    print("MODEL", env.MODEL);
    const response = await core.models.utility.invoke("Odpowiedz jednym słowem: ping", {
      // Bounds the whole call with retries: OpenAI and Anthropic time out per attempt only.
      signal: AbortSignal.timeout(env.MODEL_TIMEOUT_MS),
    });
    print("response", response.content);
    print("usage_metadata", response.usage_metadata ?? null);

    print("EMBEDDING_MODEL", env.EMBEDDING_MODEL);
    const vector = await core.embeddings.embedQuery("test");
    print("vector length", vector.length);

    if (vector.length !== env.EMBEDDING_DIMENSIONS) {
      process.stderr.write(
        `Vector length ${vector.length} differs from EMBEDDING_DIMENSIONS ${env.EMBEDDING_DIMENSIONS}\n`,
      );
      process.exitCode = 1;
    }
  } catch (error) {
    if (error instanceof ConfigError) {
      for (const issue of error.issues) process.stderr.write(`${issue}\n`);
    } else {
      process.stderr.write(`${describeError(error)}\n`);
    }
    process.exitCode = 1;
  } finally {
    await core?.close();
  }
}

await main();

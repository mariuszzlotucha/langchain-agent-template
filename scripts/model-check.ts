/**
 * Calls MODEL once and EMBEDDING_MODEL once through `core`, then prints what came back.
 * Run with `npm run model:check`. Exit code 1 on any error or a wrong vector length.
 * Talks to providers only through `core`: no provider package is imported here.
 */
import { type Core, createCore } from "../src/composition.js";
import { ConfigError, loadEnv } from "../src/config/env.js";

const API_KEY_VARS = ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "OPENROUTER_API_KEY"] as const;

/** A token with three or more asterisks in a row: a key masked by the provider. */
const MASKED_KEY = /\S*\*{3,}\S*/g;

/**
 * Replaces every configured provider key in `text`, in case a provider echoes it back.
 * Then replaces masked keys too, because their visible tail is part of the secret.
 * Example: OpenAI answers 401 with `sk-proj-****************E123`.
 * Trailing punctuation that belongs to the token is replaced with it.
 */
function redactKeys(text: string): string {
  let result = text;
  for (const name of API_KEY_VARS) {
    const value = process.env[name];
    if (value !== undefined && value !== "") result = result.replaceAll(value, `[${name}]`);
  }
  return result.replace(MASKED_KEY, "[masked key]");
}

/** Only the error name and message: the full error may carry request headers. */
function describeError(error: unknown): string {
  if (error instanceof Error) return redactKeys(`${error.name}: ${error.message}`);
  return "Unknown error";
}

function print(label: string, value: unknown): void {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  process.stdout.write(`${label}: ${redactKeys(text ?? String(value))}\n`);
}

async function main(): Promise<void> {
  let core: Core | undefined;
  try {
    const env = loadEnv(process.env);
    core = await createCore(env);

    print("MODEL", env.MODEL);
    const response = await core.models.utility.invoke("Odpowiedz jednym słowem: ping", {
      // ChatOpenRouter has no timeout of its own; bound the call here.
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

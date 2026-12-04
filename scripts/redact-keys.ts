/** A token with three or more asterisks in a row: a key masked by the provider. */
const MASKED_KEY = /\S*\*{3,}\S*/g;

/**
 * Replaces every non-empty key value in `text` with `[<NAME>]`, in case a provider echoes it back.
 * Then replaces masked keys too, because their visible tail is part of the secret.
 * Example: OpenAI answers 401 with `sk-proj-****************E123`.
 * Trailing punctuation that belongs to the token is replaced with it.
 */
export function redactKeys(
  text: string,
  keys: Readonly<Record<string, string | undefined>>,
): string {
  let result = text;
  for (const [name, value] of Object.entries(keys)) {
    if (value !== undefined && value !== "") result = result.replaceAll(value, `[${name}]`);
  }
  return result.replace(MASKED_KEY, "[masked key]");
}

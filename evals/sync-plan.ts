import { isDeepStrictEqual } from "node:util";
import type { DatasetLine } from "./dataset-schema.js";

/** An example as `listExamples` gives it: the reference is in `outputs`. */
export interface RemoteExample {
  id: string;
  inputs: unknown;
  outputs: unknown;
}

export interface SyncPlan {
  create: DatasetLine[];
  update: DatasetLine[];
  /** Ids of remote examples that the file no longer has. */
  remove: string[];
}

/**
 * Changes that make the remote dataset equal to the file (the repository is the source of truth).
 * A local line missing remotely is created; one whose `inputs` or `outputs` differ in structure
 * (key order does not matter) is updated; a remote example missing from the file is removed.
 */
export function planSync(
  local: readonly DatasetLine[],
  remote: readonly RemoteExample[],
): SyncPlan {
  const remoteById = new Map(remote.map((example) => [example.id, example]));
  const localIds = new Set(local.map((line) => line.id));
  const create: DatasetLine[] = [];
  const update: DatasetLine[] = [];
  for (const line of local) {
    const existing = remoteById.get(line.id);
    if (existing === undefined) create.push(line);
    else if (
      !isDeepStrictEqual(existing.inputs, line.inputs) ||
      !isDeepStrictEqual(existing.outputs, line.outputs)
    ) {
      update.push(line);
    }
  }
  const remove = remote.filter((example) => !localIds.has(example.id)).map(({ id }) => id);
  return { create, update, remove };
}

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
  // An empty (truncated or badly merged) file would delete the whole shared dataset.
  if (local.length === 0) {
    throw new Error(
      "the dataset file has no examples: refusing to sync (it would delete them all)",
    );
  }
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

/** `createExamples` takes the reference in `reference_outputs` (`outputs` is deprecated there). */
export function toCreateRequests(lines: readonly DatasetLine[], datasetId: string) {
  return lines.map((line) => ({
    id: line.id,
    inputs: line.inputs,
    reference_outputs: line.outputs,
    dataset_id: datasetId,
  }));
}

/** `updateExamples` takes the reference only in `outputs`. */
export function toUpdateRequests(lines: readonly DatasetLine[], datasetId: string) {
  return lines.map((line) => ({
    id: line.id,
    inputs: line.inputs,
    outputs: line.outputs,
    dataset_id: datasetId,
  }));
}

/**
 * The remote examples this run evaluates: exactly the lines of the local file, in file order.
 * Other PRs sync the same shared dataset, so the remote copy can have extra examples (ignored)
 * or differ from this file (a problem: the run would score this code on another PR's examples).
 * A problem names the example id; the caller fails the run instead of evaluating.
 */
export function selectRunExamples<
  T extends { id: string; inputs: unknown; outputs?: unknown | undefined },
>(local: readonly DatasetLine[], remote: readonly T[]): { examples: T[]; problems: string[] } {
  const remoteById = new Map(remote.map((example) => [example.id, example]));
  const examples: T[] = [];
  const problems: string[] = [];
  for (const line of local) {
    const existing = remoteById.get(line.id);
    if (existing === undefined) problems.push(`${line.id}: missing in the dataset`);
    else if (
      !isDeepStrictEqual(existing.inputs, line.inputs) ||
      !isDeepStrictEqual(existing.outputs, line.outputs)
    ) {
      problems.push(`${line.id}: differs from the file`);
    } else examples.push(existing);
  }
  return { examples, problems };
}

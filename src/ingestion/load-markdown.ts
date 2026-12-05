import { lstat, readdir, readFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";

/** One knowledge base file. `sourceId` is the POSIX path relative to the loaded directory. */
export interface SourceDocument {
  sourceId: string;
  title: string;
  url?: string;
  text: string;
}

const MAX_FILE_BYTES = 1024 * 1024;

/**
 * Loads `*.md` files of `dir` and its subdirectories, up to 1 MiB each (larger files are
 * skipped), sorted by `sourceId`. Symbolic links, to files and to directories, are skipped, so no
 * file from outside `dir` gets in. `title` is the first `# ` heading, else the file name without
 * the extension.
 */
export async function loadMarkdownDir(dir: string): Promise<SourceDocument[]> {
  const documents: SourceDocument[] = [];
  for (const sourceId of await markdownFiles(dir, "")) {
    const path = join(dir, sourceId);
    const info = await lstat(path);
    if (!info.isFile() || info.size > MAX_FILE_BYTES) continue;
    const text = await readFile(path, "utf8");
    documents.push({
      sourceId,
      title: firstHeading(text) ?? basename(sourceId, ".md"),
      text,
    });
  }
  return documents.sort((a, b) => (a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0));
}

/**
 * POSIX paths (relative to `root`) of `*.md` files under `root/relative`. Walks by hand instead of
 * `readdir({ recursive: true })`, which descends into symbolically linked directories.
 */
async function markdownFiles(root: string, relative: string): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(join(root, relative), { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    const path = relative === "" ? entry.name : `${relative}/${entry.name}`;
    if (entry.isDirectory()) files.push(...(await markdownFiles(root, path)));
    else if (entry.isFile() && extname(entry.name) === ".md") files.push(path);
  }
  return files;
}

function firstHeading(text: string): string | undefined {
  const heading = /^# (.+)$/m.exec(text)?.[1]?.trim();
  return heading === "" ? undefined : heading;
}

import { lstat, readdir, readFile } from "node:fs/promises";
import { basename, extname, join, sep } from "node:path";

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
 * skipped), sorted by `sourceId`. Symbolic links are skipped. `title` is the first `# ` heading, else the file name without
 * the extension.
 */
export async function loadMarkdownDir(dir: string): Promise<SourceDocument[]> {
  const entries = await readdir(dir, { recursive: true });
  const documents: SourceDocument[] = [];
  for (const entry of entries.sort()) {
    if (extname(entry) !== ".md") continue;
    const path = join(dir, entry);
    // `lstat`, so a symbolic link is skipped instead of pulling in a file from outside `dir`.
    const info = await lstat(path);
    if (info.isSymbolicLink() || !info.isFile() || info.size > MAX_FILE_BYTES) continue;
    const text = await readFile(path, "utf8");
    documents.push({
      sourceId: entry.split(sep).join("/"),
      title: firstHeading(text) ?? basename(entry, ".md"),
      text,
    });
  }
  return documents.sort((a, b) => (a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0));
}

function firstHeading(text: string): string | undefined {
  const heading = /^# (.+)$/m.exec(text)?.[1]?.trim();
  return heading === "" ? undefined : heading;
}

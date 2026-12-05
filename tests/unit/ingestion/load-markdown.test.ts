import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { loadMarkdownDir } from "../../../src/ingestion/load-markdown.js";

const KB_DIR = fileURLToPath(new URL("../../fixtures/kb", import.meta.url));

describe("loadMarkdownDir", () => {
  let root: string | undefined;
  afterEach(async () => {
    if (root !== undefined) await rm(root, { recursive: true, force: true });
    root = undefined;
  });

  it("loads the fixtures with the first heading as title", async () => {
    const docs = await loadMarkdownDir(KB_DIR);
    expect(docs.map((d) => d.sourceId)).toEqual(["dostawa.md", "zwroty.md"]);
    const zwroty = docs.find((d) => d.sourceId === "zwroty.md");
    expect(zwroty?.title).toBe("Zwroty");
    expect(zwroty?.text).toContain("Masz 14 dni na zwrot towaru od dnia doręczenia.");
  });

  it("takes only *.md up to 1 MiB, with POSIX paths and the file name as fallback title", async () => {
    root = await mkdtemp(join(tmpdir(), "kb-"));
    await mkdir(join(root, "faq"));
    await writeFile(join(root, "faq", "platnosci.md"), "Płacisz kartą albo BLIK-iem.\n");
    await writeFile(join(root, "notatki.txt"), "# Nie markdown\n");
    await writeFile(join(root, "duzy.md"), `# Duży\n${"a".repeat(1024 * 1024)}`);

    const docs = await loadMarkdownDir(root);

    expect(docs).toEqual([
      { sourceId: "faq/platnosci.md", title: "platnosci", text: "Płacisz kartą albo BLIK-iem.\n" },
    ]);
  });

  it("skips symbolic links to *.md files", async () => {
    root = await mkdtemp(join(tmpdir(), "kb-"));
    const outside = await mkdtemp(join(tmpdir(), "kb-outside-"));
    try {
      await writeFile(join(outside, "sekret.md"), "# Sekret\n");
      await writeFile(join(root, "zwroty.md"), "# Zwroty\n");
      await symlink(join(outside, "sekret.md"), join(root, "link.md"));

      const docs = await loadMarkdownDir(root);

      expect(docs.map((d) => d.sourceId)).toEqual(["zwroty.md"]);
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it("skips files inside a symbolically linked directory", async () => {
    root = await mkdtemp(join(tmpdir(), "kb-"));
    const outside = await mkdtemp(join(tmpdir(), "kb-outside-"));
    try {
      await writeFile(join(outside, "x.md"), "# Poza bazą\n");
      await writeFile(join(root, "zwroty.md"), "# Zwroty\n");
      await symlink(outside, join(root, "linked"), "dir");

      const docs = await loadMarkdownDir(root);

      expect(docs.map((d) => d.sourceId)).toEqual(["zwroty.md"]);
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });
});

import { describe, expect, it } from "vitest";
import { parseUnifiedDiff, unquotePath } from "./diff-parser.js";

describe("parseUnifiedDiff", () => {
  it("parsea un archivo modificado con líneas añadidas y eliminadas", () => {
    const diff = [
      "diff --git a/src/a.ts b/src/a.ts",
      "index 1111111..2222222 100644",
      "--- a/src/a.ts",
      "+++ b/src/a.ts",
      "@@ -3,0 +4,2 @@ export function f() {",
      "+  if (!x) {",
      "+    throw new Error();",
      "@@ -10,2 +12 @@ export function g() {",
      "-  a();",
      "-  b();",
      "+  c();",
      "",
    ].join("\n");

    const [file] = parseUnifiedDiff(diff);
    expect(file).toMatchObject({ oldPath: "src/a.ts", newPath: "src/a.ts", status: "modified", binary: false });
    expect(file!.hunks).toHaveLength(2);
    expect(file!.hunks[0]).toMatchObject({ addedLines: [4, 5], removedLines: [] });
    expect(file!.hunks[1]).toMatchObject({ addedLines: [12], removedLines: [10, 11], newLines: 1 });
  });

  it("detecta archivos nuevos y borrados", () => {
    const diff = [
      "diff --git a/new.ts b/new.ts",
      "new file mode 100644",
      "index 0000000..3333333",
      "--- /dev/null",
      "+++ b/new.ts",
      "@@ -0,0 +1,2 @@",
      "+export const a = 1;",
      "+export const b = 2;",
      "diff --git a/old.ts b/old.ts",
      "deleted file mode 100644",
      "index 4444444..0000000",
      "--- a/old.ts",
      "+++ /dev/null",
      "@@ -1 +0,0 @@",
      "-export const c = 3;",
    ].join("\n");

    const [added, deleted] = parseUnifiedDiff(diff);
    expect(added).toMatchObject({ status: "added", oldPath: null, newPath: "new.ts" });
    expect(added!.hunks[0]!.addedLines).toEqual([1, 2]);
    expect(deleted).toMatchObject({ status: "deleted", oldPath: "old.ts", newPath: null });
    expect(deleted!.hunks[0]!.removedLines).toEqual([1]);
  });

  it("detecta renombrados sin cambios de contenido", () => {
    const diff = [
      "diff --git a/src/x.ts b/src/y.ts",
      "similarity index 100%",
      "rename from src/x.ts",
      "rename to src/y.ts",
    ].join("\n");
    expect(parseUnifiedDiff(diff)).toEqual([
      { oldPath: "src/x.ts", newPath: "src/y.ts", status: "renamed", binary: false, hunks: [] },
    ]);
  });

  it("marca archivos binarios", () => {
    const diff = [
      "diff --git a/logo.png b/logo.png",
      "index 5555555..6666666 100644",
      "Binary files a/logo.png and b/logo.png differ",
    ].join("\n");
    expect(parseUnifiedDiff(diff)[0]).toMatchObject({ binary: true, hunks: [] });
  });

  it("ignora la marca de fin de archivo sin salto de línea", () => {
    const diff = [
      "diff --git a/a.ts b/a.ts",
      "--- a/a.ts",
      "+++ b/a.ts",
      "@@ -1 +1 @@",
      "-a",
      "\\ No newline at end of file",
      "+b",
      "\\ No newline at end of file",
    ].join("\n");
    expect(parseUnifiedDiff(diff)[0]!.hunks[0]).toMatchObject({ addedLines: [1], removedLines: [1] });
  });

  it("devuelve una lista vacía para un diff vacío", () => {
    expect(parseUnifiedDiff("")).toEqual([]);
  });
});

describe("unquotePath", () => {
  it("decodifica escapes octales UTF-8 y comillas", () => {
    expect(unquotePath('"a/caf\\303\\251.ts"')).toBe("a/café.ts");
    expect(unquotePath('"a/with\\"quote.ts"')).toBe('a/with"quote.ts');
    expect(unquotePath("a/plain.ts")).toBe("a/plain.ts");
  });
});

/**
 * Verifica el mapeo de jugadas contra el corpus: cada jugada etiquetada a mano
 * (archivo + símbolo) debe aparecer entre las jugadas que construye CodeChess.
 */
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { diffDirectories } from "../git/repo.js";
import { buildPlies, isAnalyzable } from "./build-plies.js";

const CASES_DIR = resolve(import.meta.dirname, "../../corpus/cases");

interface ExpectedPly {
  file: string;
  symbol: string;
}

const cases = readdirSync(CASES_DIR).filter((d) => existsSync(join(CASES_DIR, d, "case.json")));

describe("mapeo de jugadas sobre el corpus", () => {
  it("hay casos en el corpus", () => {
    expect(cases.length).toBeGreaterThan(0);
  });

  it.each(cases)("%s", async (caseName) => {
    const dir = join(CASES_DIR, caseName);
    const meta = JSON.parse(readFileSync(join(dir, "case.json"), "utf8")) as {
      expected: { plies: ExpectedPly[] };
    };

    const read = (side: "before" | "after", path: string | null) => {
      if (path === null) return null;
      const full = join(dir, side, path);
      return existsSync(full) ? readFileSync(full, "utf8") : null;
    };

    const files = await diffDirectories(dir, "before", "after");
    const plies = files.flatMap((f) => {
      const filePath = f.newPath ?? f.oldPath!;
      if (!isAnalyzable(filePath)) return [];
      return buildPlies({
        filePath,
        status: f.status,
        before: read("before", f.oldPath),
        after: read("after", f.newPath),
        hunks: f.hunks,
      });
    });

    const found = plies.map((p) => `${p.filePath}#${p.symbol}`);
    for (const exp of meta.expected.plies) {
      expect(found).toContain(`${exp.file}#${exp.symbol}`);
    }
  });
});

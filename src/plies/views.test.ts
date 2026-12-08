import { describe, expect, it } from "vitest";
import type { Hunk } from "../git/diff-parser.js";
import { buildPlies } from "./build-plies.js";
import { collectFile } from "./collect.js";
import { applyFix, buildPlyView, diffLines, foldContext, type ViewRow } from "./views.js";

const lines = (texts: string[], start = 1) => texts.map((text, i) => ({ no: start + i, text }));
const kinds = (rows: ViewRow[]) => rows.map((r) => r.kind[0]).join("");

function hunk(addedLines: number[], removedLines: number[] = []): Hunk {
  return { oldStart: 0, oldLines: 0, newStart: 0, newLines: 0, addedLines, removedLines };
}

describe("diffLines", () => {
  it("alinea líneas comunes y marca eliminadas y añadidas", () => {
    const rows = diffLines(lines(["a", "b", "c"]), lines(["a", "x", "c", "d"]));
    expect(rows.map((r) => [r.kind, r.oldNo, r.newNo, r.text])).toEqual([
      ["context", 1, 1, "a"],
      ["added", undefined, 2, "x"],
      ["removed", 2, undefined, "b"],
      ["context", 3, 3, "c"],
      ["added", undefined, 4, "d"],
    ]);
  });

  it("todo añadido cuando no hay versión anterior", () => {
    expect(kinds(diffLines([], lines(["a", "b"])))).toBe("aa");
  });
});

describe("foldContext", () => {
  it("pliega tramos largos sin cambios y deja 3 líneas de contexto", () => {
    const before = lines(Array.from({ length: 20 }, (_, i) => `l${i + 1}`));
    const after = lines([...before.map((l) => l.text).slice(0, 15), "NUEVA", ...before.map((l) => l.text).slice(15)]);
    const rows = foldContext(diffLines(before, after));
    expect(rows[0]).toEqual({ kind: "gap", text: "", hidden: 12 });
    expect(kinds(rows)).toBe("gccca" + "ccc" + "cc");
  });

  it("no pliega si no hay cambios ni tramos cortos", () => {
    const rows = diffLines(lines(["a", "b"]), lines(["a", "c"]));
    expect(foldContext(rows)).toEqual(rows);
  });
});

describe("applyFix", () => {
  it("aplica reemplazos y borrados sobre las líneas jugadas e ignora las de fuera", () => {
    const played = lines(["a", "it.only('x')", "console.log(1)", "b"], 10);
    const to = applyFix(played, {
      description: "d",
      edits: [
        { line: 11, text: "it('x')" },
        { line: 12, text: null },
        { line: 99, text: "fuera" },
      ],
    });
    expect(to).toBe("a\nit('x')\nb");
  });
});

describe("buildPlyView", () => {
  it("compara la región del símbolo antes y después", () => {
    const before = "export function f() {\n  return 1;\n}\n\nexport function g() {}\n";
    const after = "export function f() {\n  return 2;\n}\n\nexport function g() {}\n";
    const file = collectFile({ filePath: "src/a.ts", status: "modified", before, after, hunks: [hunk([2], [2])] });
    const ply = file.plies.find((p) => p.symbol === "f")!;
    const view = buildPlyView(file, ply);
    expect(view.rows.map((r) => [r.kind, r.text])).toEqual([
      ["context", "export function f() {"],
      ["added", "  return 2;"],
      ["removed", "  return 1;"],
      ["context", "}"],
    ]);
    expect(view.suggestions).toEqual([]);
  });

  it("un símbolo nuevo se muestra completo como añadido", () => {
    const after = "export const a = 1;\n";
    const file = collectFile({ filePath: "src/a.ts", status: "added", before: null, after, hunks: [hunk([1])] });
    expect(kinds(buildPlyView(file, file.plies[0]!).rows)).toBe("a");
  });

  it("un archivo eliminado se muestra completo como eliminado", () => {
    const before = "export const a = 1;\nexport const b = 2;";
    const file = collectFile({ filePath: "src/a.ts", status: "deleted", before, after: null, hunks: [hunk([], [1, 2])] });
    expect(kinds(buildPlyView(file, buildPlies(file)[0]!).rows)).toBe("rr");
  });

  it("genera una sugerencia por cada hallazgo con arreglo, partiendo de lo jugado", () => {
    const after = "export async function f() {\n  work();\n}\nasync function work() {}\n";
    const file = collectFile({ filePath: "src/a.ts", status: "added", before: null, after, hunks: [hunk([1, 2, 3, 4])] });
    const ply = file.plies.find((p) => p.symbol === "f")!;
    const view = buildPlyView(file, ply, [
      {
        id: "x",
        ruleId: "ROB-FLOAT-001",
        provider: "static",
        kind: "negative",
        filePath: "src/a.ts",
        range: { startLine: 2, endLine: 2 },
        severity: "medium",
        confidence: 0.85,
        impact: 0.5,
        confirmed: false,
        evidence: "e",
        explanation: "x",
        fix: { description: "await", edits: [{ line: 2, text: "  await work();" }] },
      },
    ]);
    expect(view.suggestions).toEqual([
      {
        id: "x",
        source: "rule",
        description: "await",
        from: "export async function f() {\n  work();\n}",
        to: "export async function f() {\n  await work();\n}",
        startLine: 1,
      },
    ]);
  });

  it("la mejor jugada de la IA con código es la primera sugerencia; sin código no hay", () => {
    const after = "export function total(xs: any[]) {\n  return xs.length;\n}\n";
    const file = collectFile({ filePath: "src/a.ts", status: "added", before: null, after, hunks: [hunk([1, 2, 3])] });
    const ply = file.plies[0]!;
    const code = "export function total(xs: readonly unknown[]) {\n  return xs.length;\n}\n";
    const view = buildPlyView(file, ply, [], { gap: "minor", description: "Sin any.", code });
    expect(view.suggestions[0]).toMatchObject({
      id: "best-move",
      source: "ai",
      from: "export function total(xs: any[]) {\n  return xs.length;\n}",
      to: code.trimEnd(),
    });
    expect(buildPlyView(file, ply, [], { gap: "none", description: "Bien." }).suggestions).toEqual([]);
  });

  it("un archivo eliminado no tiene sugerencias", () => {
    const file = collectFile({ filePath: "src/a.ts", status: "deleted", before: "export const a = 1;", after: null, hunks: [hunk([], [1])] });
    expect(buildPlyView(file, file.plies[0]!, [], { gap: "minor", description: "d", code: "x" }).suggestions).toEqual([]);
  });
});

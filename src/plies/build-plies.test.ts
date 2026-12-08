import { describe, expect, it } from "vitest";
import type { Hunk } from "../git/diff-parser.js";
import { buildPlies, type FileChange, isAnalyzable } from "./build-plies.js";

function hunk(addedLines: number[], removedLines: number[] = []): Hunk {
  return { oldStart: 0, oldLines: 0, newStart: 0, newLines: 0, addedLines, removedLines };
}

function change(partial: Partial<FileChange> & Pick<FileChange, "hunks">): FileChange {
  return { filePath: "src/a.ts", status: "modified", before: null, after: null, ...partial };
}

const symbols = (c: FileChange) => buildPlies(c).map((p) => [p.symbol, p.symbolKind]);

describe("buildPlies", () => {
  it("asigna un cambio dentro de un método a Clase.método", () => {
    const after = [
      "export class UserService {", // 1
      "  save(u: User) {", //          2
      "    validate(u);", //           3
      "    return db.save(u);", //     4
      "  }", //                        5
      "}", //                          6
    ].join("\n");
    expect(symbols(change({ after, hunks: [hunk([3])] }))).toEqual([["UserService.save", "method"]]);
  });

  it("incluye el JSDoc en el símbolo que documenta", () => {
    const after = ["/**", " * Suma.", " */", "export function sum(a: number, b: number) {", "  return a + b;", "}"].join(
      "\n",
    );
    expect(symbols(change({ after, hunks: [hunk([2])] }))).toEqual([["sum", "function"]]);
  });

  it("agrupa todos los imports en una sola jugada", () => {
    const after = ['import { a } from "./a";', 'import { b } from "./b";', "", "export const x = a + b;"].join("\n");
    const plies = buildPlies(change({ after, hunks: [hunk([1, 2])] }));
    expect(plies).toHaveLength(1);
    expect(plies[0]).toMatchObject({ symbol: "imports", addedLines: [1, 2] });
  });

  it("ignora líneas en blanco", () => {
    const after = ["export function a() {}", "", "export function b() {}"].join("\n");
    expect(symbols(change({ after, hunks: [hunk([2, 3])] }))).toEqual([["b", "function"]]);
  });

  it("trata una constante con arrow function como función", () => {
    const after = "export const handler = async (req: Request) => {\n  return ok(req);\n};";
    expect(symbols(change({ after, hunks: [hunk([2])] }))).toEqual([["handler", "function"]]);
  });

  it("usa la llamada de nivel superior como símbolo en archivos de test", () => {
    const after = [
      'describe("total", () => {', // 1
      '  it("suma", () => {', //       2
      "    expect(1).toBe(1);", //     3
      "  });", //                      4
      "});", //                        5
    ].join("\n");
    expect(symbols(change({ filePath: "test/t.test.ts", after, hunks: [hunk([3])] }))).toEqual([
      ["describe(total)", "statement"],
    ]);
  });

  it("asigna líneas eliminadas al símbolo del archivo anterior", () => {
    const before = ["export function keep() {}", "export function gone() {", "  return 1;", "}"].join("\n");
    const after = "export function keep() {}";
    const plies = buildPlies(change({ before, after, hunks: [hunk([], [2, 3, 4])] }));
    expect(plies).toEqual([
      expect.objectContaining({ symbol: "gone", removedLines: [2, 3, 4], range: { startLine: 2, endLine: 4 } }),
    ]);
  });

  it("usa el rango nuevo si el símbolo sigue existiendo y solo perdió líneas", () => {
    const before = ["function f() {", "  a();", "  b();", "}"].join("\n");
    const after = ["// cabecera", "function f() {", "  a();", "}"].join("\n");
    const plies = buildPlies(change({ before, after, hunks: [hunk([1]), hunk([], [3])] }));
    expect(plies.find((p) => p.symbol === "f")).toMatchObject({ range: { startLine: 2, endLine: 4 }, removedLines: [3] });
  });

  it("produce una jugada de bloque para líneas fuera de cualquier símbolo", () => {
    const after = ["// Copyright 2026", "// Licencia Apache-2.0", "export const x = 1;"].join("\n");
    expect(buildPlies(change({ after, hunks: [hunk([1, 2])] }))).toEqual([
      expect.objectContaining({ symbol: "<líneas 1-2>", symbolKind: "hunk", addedLines: [1, 2] }),
    ]);
  });

  it("representa un archivo borrado como una sola jugada", () => {
    const before = "export const a = 1;\nexport const b = 2;\n";
    const plies = buildPlies(change({ status: "deleted", before, hunks: [hunk([], [1, 2])] }));
    expect(plies).toEqual([expect.objectContaining({ symbolKind: "file-deleted", removedLines: [1, 2] })]);
  });

  it("parsea JSX", () => {
    const after = ["export function Button() {", "  return <button>Ok</button>;", "}"].join("\n");
    expect(symbols(change({ filePath: "src/Button.tsx", after, hunks: [hunk([2])] }))).toEqual([["Button", "function"]]);
  });

  it("califica getters, constructores y propiedades con función", () => {
    const after = [
      "class A {", //                         1
      "  constructor(private x: number) {", // 2
      "    this.x = x;", //                   3
      "  }", //                               4
      "  get value() {", //                   5
      "    return this.x;", //                6
      "  }", //                               7
      "  onClick = () => {", //               8
      "    this.x++;", //                     9
      "  };", //                              10
      "}", //                                 11
    ].join("\n");
    expect(symbols(change({ after, hunks: [hunk([3, 6, 9])] }))).toEqual([
      ["A.constructor", "method"],
      ["A.get value", "method"],
      ["A.onClick", "method"],
    ]);
  });
});

describe("isAnalyzable", () => {
  it.each([
    ["src/a.ts", true],
    ["src/a.tsx", true],
    ["src/a.mjs", true],
    ["src/a.d.ts", false],
    ["README.md", false],
    ["package.json", false],
  ])("%s → %s", (path, expected) => {
    expect(isAnalyzable(path)).toBe(expected);
  });
});

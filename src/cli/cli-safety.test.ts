/** Endurecimiento de la CLI: objetivos, escritura en .codechess/ y salida de terminal. */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { terminalSafe, terminalSafeDeep } from "../report/terminal.js";
import { parseGameSpec, UsageError } from "./game-spec.js";
import { OutputError, writeOutput } from "./output.js";

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
const temp = (prefix: string) => {
  const d = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(d);
  return d;
};

describe("parseGameSpec", () => {
  it("entiende staged, commit y rango", () => {
    expect(parseGameSpec(undefined, false)).toEqual({ kind: "staged" });
    expect(parseGameSpec("HEAD", false)).toEqual({ kind: "commit", rev: "HEAD" });
    expect(parseGameSpec("main..HEAD", false)).toEqual({ kind: "range", base: "main", head: "HEAD" });
  });

  it.each(["--output=x", "-h", "main..--all", "--git-dir=/tmp..HEAD"])("rechaza %s, que git leería como opción", (t) => {
    expect(() => parseGameSpec(t, false)).toThrow(UsageError);
  });
});

describe("writeOutput", () => {
  it("crea .codechess/.gitignore al escribir dentro de .codechess/", () => {
    const root = temp("codechess-out-");
    writeOutput(root, join(root, ".codechess", "reports", "r.html"), "<html>");
    expect(readFileSync(join(root, ".codechess", "reports", "r.html"), "utf8")).toBe("<html>");
    expect(readFileSync(join(root, ".codechess", ".gitignore"), "utf8")).toContain("*");
  });

  it("no escribe a través de un .codechess que es symlink", () => {
    const root = temp("codechess-out-");
    const outside = temp("codechess-outside-");
    symlinkSync(outside, join(root, ".codechess"));
    expect(() => writeOutput(root, join(root, ".codechess", "ai", "request.json"), "{}")).toThrow(OutputError);
    expect(existsSync(join(outside, "ai"))).toBe(false);
  });

  it("no pisa el destino de un archivo de reporte que es symlink (aunque esté roto)", () => {
    const root = temp("codechess-out-");
    mkdirSync(join(root, ".codechess", "reports"), { recursive: true });
    symlinkSync(join(root, "no-existe"), join(root, ".codechess", "reports", "review-staged.html"));
    expect(() => writeOutput(root, join(root, ".codechess", "reports", "review-staged.html"), "x")).toThrow(OutputError);
    expect(existsSync(join(root, "no-existe"))).toBe(false);
  });

  it("no crea el destino de un .codechess/.gitignore que es symlink roto", () => {
    const root = temp("codechess-out-");
    const outside = temp("codechess-outside-");
    mkdirSync(join(root, ".codechess"));
    symlinkSync(join(outside, "creado-por-codechess"), join(root, ".codechess", ".gitignore"));
    expect(() => writeOutput(root, join(root, ".codechess", "ai", "request.json"), "{}")).toThrow(OutputError);
    expect(existsSync(join(outside, "creado-por-codechess"))).toBe(false);
  });

  it("respeta un .codechess/.gitignore que ya existe", () => {
    const root = temp("codechess-out-");
    mkdirSync(join(root, ".codechess"));
    writeFileSync(join(root, ".codechess", ".gitignore"), "propio\n");
    writeOutput(root, join(root, ".codechess", "r.json"), "{}");
    expect(readFileSync(join(root, ".codechess", ".gitignore"), "utf8")).toBe("propio\n");
  });

  it("fuera de .codechess/ (--out elegido por el usuario) escribe normalmente", () => {
    const root = temp("codechess-out-");
    const out = join(temp("codechess-dest-"), "sub", "r.html");
    writeOutput(root, out, "ok");
    expect(readFileSync(out, "utf8")).toBe("ok");
    expect(existsSync(join(root, ".codechess"))).toBe(false);
  });
});

describe("terminalSafe", () => {
  it("quita secuencias de escape y controles bidi, conserva saltos y tabulaciones", () => {
    expect(terminalSafe("fix\u001b]52;c;ZWNobw==\u0007 ok\n\tsí")).toBe("fix]52;c;ZWNobw== ok\n\tsí");
    expect(terminalSafe("a‮b⁦c")).toBe("abc");
  });

  it("limpia todos los textos de un objeto", () => {
    expect(terminalSafeDeep({ m: "x\u001b[2J", list: [{ p: "\u009bfile" }], n: 3, b: null })).toEqual({ m: "x[2J", list: [{ p: "file" }], n: 3, b: null });
  });
});

/**
 * Regresión: los mensajes que ve quien instaló CodeChess con npm/npx no deben
 * asumir que está dentro del repo de desarrollo (ver docs/DESARROLLO.md).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = resolve(import.meta.dirname, "..");

/** Indicios de instrucciones pensadas solo para desarrollo. */
const DEV_ONLY = [/node dist\/cli\.js/, /npm link/, /\.tgz\b/, /npm pack/, /Desktop\/projects/, /\.claude\/skills\/codechess-review a /];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return name.endsWith(".ts") && !name.endsWith(".test.ts") ? [full] : [];
  });
}

describe("mensajes de producción", () => {
  it("ningún archivo de src/ menciona comandos o rutas de desarrollo", () => {
    const hits = sourceFiles(SRC).flatMap((file) =>
      readFileSync(file, "utf8")
        .split("\n")
        .flatMap((line, i) => (DEV_ONLY.some((re) => re.test(line)) ? [`${relative(SRC, file)}:${i + 1}: ${line.trim()}`] : [])),
    );
    expect(hits).toEqual([]);
  });

  it("la documentación de usuario (README y guía de uso) no da instrucciones de desarrollo", () => {
    const root = resolve(SRC, "..");
    const hits = ["README.md", "docs/GUIA_DE_USO.md"].flatMap((file) =>
      readFileSync(join(root, file), "utf8")
        .split("\n")
        .flatMap((line, i) => (DEV_ONLY.some((re) => re.test(line)) ? [`${file}:${i + 1}: ${line.trim()}`] : [])),
    );
    expect(hits).toEqual([]);
  });

  it("los comandos sugeridos al usuario usan npx @fadacode/codechess-analyzer", () => {
    const cli = readFileSync(join(SRC, "cli", "index.ts"), "utf8");
    // Sugerencias entre comillas invertidas o en pc.cyan(...): siempre con npx.
    const bare = [...cli.matchAll(/[`"(]codechess (review|skill|ai)\b/g)].map((m) => m[0]);
    expect(bare).toEqual([]);
  });
});

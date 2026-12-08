/**
 * Integración real con ESLint. El proyecto de prueba se crea dentro de
 * node_modules/.tmp para que Node resuelva el ESLint instalado como devDependency.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { EslintRunner } from "./eslint.js";

const projectTmp = resolve(import.meta.dirname, "../../node_modules/.tmp");
const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function project(withConfig: boolean, inside = true): string {
  mkdirSync(projectTmp, { recursive: true });
  const dir = mkdtempSync(join(inside ? projectTmp : tmpdir(), "codechess-eslint-"));
  dirs.push(dir);
  if (withConfig) {
    writeFileSync(join(dir, "eslint.config.mjs"), 'export default [{ rules: { eqeqeq: "error" } }];\n');
  }
  return dir;
}

describe("EslintRunner", () => {
  it("usa el ESLint del proyecto con su configuración", async () => {
    const { runner, status } = await EslintRunner.create(project(true));
    expect(status).toMatchObject({ available: true, detail: expect.stringMatching(/^v\d+/) });
    const { messages, errors } = await runner!.lint(new Map([["src/a.js", "export const f = (a) => a == 1;\n"]]));
    expect(errors).toEqual([]);
    expect(messages.get("src/a.js")).toEqual([expect.objectContaining({ ruleId: "eqeqeq", severity: 2, line: 1 })]);
  });

  it("informa si falta la configuración", async () => {
    const { runner, status } = await EslintRunner.create(project(false));
    expect(runner).toBeNull();
    expect(status).toEqual({ available: false, detail: "sin archivo de configuración" });
  });

  it("informa si ESLint no está instalado en el proyecto", async () => {
    const { runner, status } = await EslintRunner.create(project(true, false));
    expect(runner).toBeNull();
    expect(status).toEqual({ available: false, detail: "no instalado en el proyecto" });
  });
});

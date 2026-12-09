import { describe, expect, it } from "vitest";
import { evaluatesWithAi, resolveFormat, writesExtraHtml } from "./report-format.js";

const run = (over: Partial<Parameters<typeof evaluatesWithAi>[0]> = {}) => ({
  ai: false,
  dryRun: false,
  aiExport: false,
  aiImport: false,
  ...over,
});

describe("formato del reporte", () => {
  it("--format explícito gana; si no, --open implica html; si no, la configuración", () => {
    expect(resolveFormat({ format: "json", open: true, configFormat: "pretty" })).toBe("json");
    expect(resolveFormat({ open: true, configFormat: "pretty" })).toBe("html");
    expect(resolveFormat({ open: false, configFormat: "json" })).toBe("json");
    expect(resolveFormat({ open: false, configFormat: "pretty" })).toBe("pretty");
  });

  it.each([
    ["--ai", run({ ai: true })],
    ["--ai-import", run({ aiImport: true })],
  ])("con una evaluación real (%s) y salida pretty también guarda el HTML", (_, r) => {
    expect(writesExtraHtml("pretty", r)).toBe(true);
  });

  it.each([
    ["sin IA", "pretty", run()],
    ["--dry-run", "pretty", run({ ai: true, dryRun: true })],
    ["--ai-export", "pretty", run({ ai: true, aiExport: true })],
    ["json", "json", run({ ai: true })],
    ["html (ya es el formato principal)", "html", run({ ai: true })],
  ] as const)("no guarda un HTML extra: %s", (_, format, r) => {
    expect(writesExtraHtml(format, r)).toBe(false);
  });
});

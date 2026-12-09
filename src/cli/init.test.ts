import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ConfigSchema } from "../config/config.js";
import { InitError, schemaUrlFor, writeInitialConfig } from "./init.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "codechess-init-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const read = () => JSON.parse(readFileSync(join(dir, "codechess.config.json"), "utf8")) as Record<string, unknown>;

describe("init", () => {
  it("escribe todas las opciones con sus valores por defecto y un $schema válido", () => {
    const r = writeInitialConfig(dir, { force: false, version: "9.9.9" });
    expect(r.replaced).toBe(false);
    const file = read();
    expect(file.$schema).toBe("https://unpkg.com/@fadacode/codechess-analyzer@9.9.9/schema/config.json");
    const { $schema: _, ...rest } = file;
    expect(rest).toEqual(ConfigSchema.parse({}));
    expect(Object.keys(file)).toEqual(["$schema", "mode", "include", "exclude", "rules", "ai", "report", "limits"]);
    expect(ConfigSchema.safeParse(file).success).toBe(true);
  });

  it("no sobrescribe sin --force y con --force reemplaza", () => {
    writeFileSync(join(dir, "codechess.config.json"), '{ "mode": "balanced" }\n');
    expect(() => writeInitialConfig(dir, { force: false, version: "1.0.0" })).toThrow(InitError);
    expect(read()).toEqual({ mode: "balanced" });
    expect(writeInitialConfig(dir, { force: true, version: "1.0.0" }).replaced).toBe(true);
    expect(read().mode).toBe("advisory");
  });

  it("rechaza un enlace simbólico, incluso con --force", () => {
    writeFileSync(join(dir, "fuera.json"), "{}");
    symlinkSync(join(dir, "fuera.json"), join(dir, "codechess.config.json"));
    expect(() => writeInitialConfig(dir, { force: true, version: "1.0.0" })).toThrow(/enlace simbólico/);
    expect(readFileSync(join(dir, "fuera.json"), "utf8")).toBe("{}");
  });

  it("usa el schema instalado en el proyecto si existe (funciona sin red)", () => {
    const local = join(dir, "node_modules", "@fadacode", "codechess-analyzer", "schema");
    mkdirSync(local, { recursive: true });
    writeFileSync(join(local, "config.json"), "{}");
    expect(schemaUrlFor(dir, "1.0.0")).toBe("./node_modules/@fadacode/codechess-analyzer/schema/config.json");
  });
});

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { RuleDefinition } from "../rules/types.js";
import { aiExclusionFilter, applyRuleOverrides, ConfigError, configJsonSchema, loadConfig, parseConfig, pathFilter } from "./config.js";

const KNOWN = new Set(["A-001", "B-001"]);
const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), "codechess-config-"));
  dirs.push(d);
  return d;
}

describe("parseConfig", () => {
  it("un objeto vacío da todos los valores por defecto", () => {
    const { config, warnings } = parseConfig({}, KNOWN);
    expect(config).toMatchObject({
      mode: "advisory",
      include: ["**/*"],
      rules: {},
      ai: { enabled: false, provider: "ollama" },
      report: { format: "pretty", language: "es" },
      limits: { maxMovesPerGame: 50, maxPliesPerMove: 40, maxChangedLinesPerMove: 1500 },
    });
    expect(warnings).toEqual([]);
  });

  it("completa los valores por defecto de un objeto parcial", () => {
    const { config } = parseConfig({ limits: { maxPliesPerMove: 10 } }, KNOWN);
    expect(config.limits).toEqual({ maxMovesPerGame: 50, maxPliesPerMove: 10, maxChangedLinesPerMove: 1500 });
  });

  it("rechaza valores inválidos y claves desconocidas con un mensaje claro", () => {
    expect(() => parseConfig({ mode: "strict" }, KNOWN)).toThrow(ConfigError);
    expect(() => parseConfig({ mdoe: "balanced" }, KNOWN)).toThrow(/mdoe/);
    expect(() => parseConfig({ rules: { "A-001": "warn" } }, KNOWN)).toThrow(ConfigError);
  });

  it("avisa de reglas desconocidas", () => {
    const { warnings } = parseConfig({ rules: { "X-999": "off" }, ai: { enabled: true } }, KNOWN);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("X-999");
  });

  it("la IA usa Ollama local por defecto; el modelo se resuelve según la memoria", () => {
    const { ai } = parseConfig({}, KNOWN).config;
    expect(ai).toMatchObject({ enabled: false, provider: "ollama", ollama: { numCtx: 16_384 } });
    expect(ai).not.toHaveProperty("effort");
    expect(ai.model).toBeUndefined();
  });

  it("acepta Ollama como proveedor y rechaza proveedores desconocidos", () => {
    expect(parseConfig({ ai: { provider: "ollama", ollama: { host: "http://pc:11434" } } }, KNOWN).config.ai.provider).toBe("ollama");
    expect(() => parseConfig({ ai: { provider: "openai" } }, KNOWN)).toThrow(ConfigError);
  });

  it("explica que el modo por API de Anthropic se retiró (ADR-011)", () => {
    expect(() => parseConfig({ ai: { provider: "anthropic" } }, KNOWN)).toThrow(/se retiró/);
    expect(() => parseConfig({ ai: { provider: "ollama", effort: "low" } }, KNOWN)).toThrow(/ai\.effort ya no existen/);
  });
});

describe("loadConfig", () => {
  it("sin archivo usa los valores por defecto", () => {
    expect(loadConfig(tempDir(), KNOWN)).toMatchObject({ path: null, config: { mode: "advisory" } });
  });

  it("lee el archivo de la raíz", () => {
    const d = tempDir();
    writeFileSync(join(d, "codechess.config.json"), JSON.stringify({ mode: "balanced" }));
    expect(loadConfig(d, KNOWN)).toMatchObject({ path: join(d, "codechess.config.json"), config: { mode: "balanced" } });
  });

  it("informa si el JSON está mal formado", () => {
    const d = tempDir();
    writeFileSync(join(d, "codechess.config.json"), "{ mode: balanced }");
    expect(() => loadConfig(d, KNOWN)).toThrow(/no es JSON válido/);
  });
});

describe("applyRuleOverrides", () => {
  const rule = (id: string): RuleDefinition => ({
    id,
    kind: "negative",
    title: id,
    severity: "low",
    confidence: 0.9,
    blocking: false,
    check: () => [{ range: { startLine: 1, endLine: 1 }, evidence: "e", explanation: "x", severity: "high" }],
  });

  it("desactiva reglas y cambia severidad y bloqueo", () => {
    const [b] = applyRuleOverrides([rule("A-001"), rule("B-001")], {
      "A-001": "off",
      "B-001": { severity: "critical", blocking: true },
    });
    expect(b).toMatchObject({ id: "B-001", severity: "critical", blocking: true });
  });

  it("la severidad configurada gana sobre la que propone el hallazgo", () => {
    const [b] = applyRuleOverrides([rule("B-001")], { "B-001": { severity: "medium" } });
    expect(b!.check({} as never)[0]!.severity).toBeUndefined();
    const [untouched] = applyRuleOverrides([rule("B-001")], { "B-001": { blocking: true } });
    expect(untouched!.check({} as never)[0]!.severity).toBe("high");
  });
});

describe("pathFilter", () => {
  it("por defecto incluye todo salvo carpetas generadas", () => {
    const { config } = parseConfig({}, KNOWN);
    const f = pathFilter(config);
    expect(f("src/a.ts")).toBe(true);
    expect(f(".github/scripts/x.ts")).toBe(true);
    expect(f("dist/a.js")).toBe(false);
    expect(f("packages/x/node_modules/y/index.js")).toBe(false);
    expect(f("src/api.generated.ts")).toBe(false);
  });

  it("respeta include y exclude personalizados", () => {
    const f = pathFilter({ include: ["src/**"], exclude: ["src/legacy/**"] });
    expect(f("src/a.ts")).toBe(true);
    expect(f("src/legacy/a.ts")).toBe(false);
    expect(f("test/a.ts")).toBe(false);
  });
});

describe("configJsonSchema", () => {
  it("documenta las propiedades de la configuración", () => {
    const schema = configJsonSchema() as { properties: Record<string, unknown> };
    expect(Object.keys(schema.properties)).toEqual(
      expect.arrayContaining(["mode", "include", "exclude", "rules", "ai", "report", "limits"]),
    );
  });

  it("cada opción tiene una descripción, para la ayuda del editor", () => {
    type Node = { description?: string; properties?: Record<string, Node> };
    const missing: string[] = [];
    const walk = (node: Node, path: string) => {
      for (const [key, child] of Object.entries(node.properties ?? {})) {
        if (!child.description) missing.push(`${path}${key}`);
        walk(child, `${path}${key}.`);
      }
    };
    const schema = configJsonSchema() as Node;
    walk(schema, "");
    expect(schema.description).toBeTruthy();
    expect(missing).toEqual([]);
  });

  it("ai.ollama.timeoutMinutes: por defecto 10, entre 1 y 60", () => {
    expect(parseConfig({}, new Set()).config.ai.ollama.timeoutMinutes).toBe(10);
    expect(() => parseConfig({ ai: { ollama: { timeoutMinutes: 0 } } }, new Set())).toThrow();
    expect(() => parseConfig({ ai: { ollama: { timeoutMinutes: 61 } } }, new Set())).toThrow();
  });

  it("ai.ollama.batchSize: por defecto 5, entre 1 y 40", () => {
    expect(parseConfig({}, new Set()).config.ai.ollama.batchSize).toBe(5);
    expect(() => parseConfig({ ai: { ollama: { batchSize: 0 } } }, new Set())).toThrow();
    expect(() => parseConfig({ ai: { ollama: { batchSize: 41 } } }, new Set())).toThrow();
  });
});

describe("aiExclusionFilter", () => {
  const filter = aiExclusionFilter(parseConfig({ ai: { exclude: ["legacy/**"] } }, new Set()).config);
  it.each([".env.local", "config/Prod.PEM", "deploy/id_rsa", "infra/prod.tfvars", ".npmrc", "certs/app.PFX", "legacy/a.ts"])(
    "nunca envía %s a la IA",
    (path) => expect(filter(path)).toBe(true),
  );
  it("envía el código normal", () => expect(filter("src/user.service.ts")).toBe(false));
});

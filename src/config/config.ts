/**
 * Configuración del proyecto: `codechess.config.json` (ADR-004).
 * Sin archivo rigen los valores por defecto (cero configuración).
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import picomatch from "picomatch";
import { z } from "zod";
import { SeveritySchema } from "../core/schema.js";
import type { RuleDefinition } from "../rules/types.js";

export const CONFIG_FILE = "codechess.config.json";

export const DEFAULT_EXCLUDE = [
  "**/node_modules/**",
  "**/dist/**",
  "**/build/**",
  "**/coverage/**",
  "**/vendor/**",
  "**/__snapshots__/**",
  "**/*.min.js",
  "**/*.generated.*",
];

const RuleOverrideSchema = z.union([
  z.literal("off"),
  z
    .object({
      severity: SeveritySchema.optional(),
      blocking: z.boolean().optional(),
    })
    .strict(),
]);

export const ConfigSchema = z
  .object({
    $schema: z.string().optional(),
    mode: z.enum(["advisory", "balanced"]).default("advisory"),
    include: z.array(z.string()).default(["**/*"]),
    exclude: z.array(z.string()).default(DEFAULT_EXCLUDE),
    rules: z.record(z.string(), RuleOverrideSchema).default({}),
    ai: z
      .object({
        enabled: z.boolean().default(false),
        /** ollama: modelo local, gratis (ADR-009). El agente de código no necesita proveedor (ADR-010). */
        provider: z.enum(["ollama"]).default("ollama"),
        /** Por defecto: el modelo recomendado para la memoria del equipo. */
        model: z.string().optional(),
        /** Tope duro: la configuración viaja con el repo y no debe poder pedir prompts enormes. */
        maxInputTokens: z.number().int().positive().max(200_000).default(30_000),
        exclude: z.array(z.string()).default([]),
        ollama: z
          .object({
            /** Por defecto: OLLAMA_HOST o http://127.0.0.1:11434. */
            host: z.string().optional(),
            /** Ventana de contexto que se pide a Ollama (tokens). */
            numCtx: z.number().int().min(4096).default(16_384),
          })
          .strict()
          .prefault({}),
      })
      .strict()
      .prefault({}),
    report: z
      .object({
        format: z.enum(["pretty", "json", "html"]).default("pretty"),
        language: z.enum(["es"]).default("es"),
      })
      .strict()
      .prefault({}),
    limits: z
      .object({
        maxMovesPerGame: z.number().int().positive().default(50),
        maxPliesPerMove: z.number().int().positive().default(40),
        maxChangedLinesPerMove: z.number().int().positive().default(1500),
      })
      .strict()
      .prefault({}),
  })
  .strict();

export type Config = z.infer<typeof ConfigSchema>;
export type RuleOverride = z.infer<typeof RuleOverrideSchema>;

export class ConfigError extends Error {
  override name = "ConfigError";
}

export interface LoadedConfig {
  config: Config;
  /** Ruta del archivo leído, o null si se usan los valores por defecto. */
  path: string | null;
  warnings: string[];
}

/** Opciones del modo por API, retirado en ADR-011: se explican en lugar de un error genérico. */
function rejectRetiredAiOptions(raw: unknown): void {
  const ai = (raw as { ai?: unknown } | null)?.ai;
  if (typeof ai !== "object" || ai === null) return;
  const { provider, effort } = ai as { provider?: unknown; effort?: unknown };
  if (provider === "anthropic" || effort !== undefined) {
    throw new ConfigError(
      `${CONFIG_FILE}: el modo por API de Anthropic se retiró (ai.provider "anthropic" y ai.effort ya no existen). ` +
        'Quita esas opciones y usa tu agente de código (npx @fadacode/codechess-analyzer skill install) o Ollama ("ai": { "provider": "ollama" }).',
    );
  }
}

export function parseConfig(raw: unknown, knownRuleIds: ReadonlySet<string>): Omit<LoadedConfig, "path"> {
  rejectRetiredAiOptions(raw);
  const result = ConfigSchema.safeParse(raw);
  if (!result.success) {
    throw new ConfigError(`${CONFIG_FILE} no es válido:\n${z.prettifyError(result.error)}`);
  }
  const config = result.data;
  const warnings: string[] = [];
  for (const id of Object.keys(config.rules)) {
    if (!knownRuleIds.has(id)) warnings.push(`${CONFIG_FILE}: la regla "${id}" no existe y se ignora.`);
  }
  return { config, warnings };
}

export function loadConfig(root: string, knownRuleIds: ReadonlySet<string>): LoadedConfig {
  const path = join(root, CONFIG_FILE);
  if (!existsSync(path)) return { ...parseConfig({}, knownRuleIds), path: null };
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (err) {
    throw new ConfigError(`${CONFIG_FILE} no es JSON válido: ${(err as Error).message}`);
  }
  return { ...parseConfig(raw, knownRuleIds), path };
}

/** Aplica `rules` de la configuración: desactiva reglas o cambia severidad y bloqueo. */
export function applyRuleOverrides(
  rules: readonly RuleDefinition[],
  overrides: Readonly<Record<string, RuleOverride>>,
): RuleDefinition[] {
  return rules.flatMap((rule) => {
    const o = overrides[rule.id];
    if (o === undefined) return [rule];
    if (o === "off") return [];
    const severity = o.severity;
    return [
      {
        ...rule,
        ...(severity === undefined ? {} : { severity }),
        ...(o.blocking === undefined ? {} : { blocking: o.blocking }),
        // La severidad de la configuración también gana sobre la que proponga cada hallazgo.
        check: severity === undefined ? rule.check : (ctx) => rule.check(ctx).map(({ severity: _, ...hit }) => hit),
      },
    ];
  });
}

/** Filtro de rutas según `include` y `exclude`. */
export function pathFilter(config: Pick<Config, "include" | "exclude">): (path: string) => boolean {
  const included = picomatch(config.include, { dot: true });
  const excluded = picomatch(config.exclude, { dot: true });
  return (path) => included(path) && !excluded(path);
}

/** Rutas que nunca se envían a la IA, además de `ai.exclude`. */
export const SENSITIVE_PATHS = [
  "**/.env*",
  "**/*.pem",
  "**/*.key",
  "**/*.p12",
  "**/*.pfx",
  "**/*.jks",
  "**/*.keystore",
  "**/id_rsa*",
  "**/id_ed25519*",
  "**/.npmrc",
  "**/*.tfvars",
  "**/secrets/**",
  "**/credentials*",
];

export function aiExclusionFilter(config: Pick<Config, "ai">): (path: string) => boolean {
  const sensitive = picomatch(SENSITIVE_PATHS, { dot: true, nocase: true });
  const excluded = config.ai.exclude.length > 0 ? picomatch(config.ai.exclude, { dot: true }) : () => false;
  return (path) => sensitive(path) || excluded(path);
}

export function configJsonSchema(): unknown {
  return z.toJSONSchema(ConfigSchema, { io: "input", unrepresentable: "any" });
}

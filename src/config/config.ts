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

const RuleOverrideSchema = z
  .union([
    z.literal("off"),
    z
      .object({
        severity: SeveritySchema.optional().describe("Severidad de los hallazgos de esta regla."),
        blocking: z.boolean().optional().describe("Si un hallazgo confirmado de esta regla bloquea la partida en modo balanced."),
      })
      .strict(),
  ])
  .describe('"off" desactiva la regla; { "severity", "blocking" } ajusta su severidad o su bloqueo.');

export const ConfigSchema = z
  .object({
    $schema: z.string().optional().describe("JSON Schema de este archivo: da autocompletado y ayuda en el editor."),
    mode: z
      .enum(["advisory", "balanced"])
      .default("advisory")
      .describe("advisory solo informa; balanced bloquea (código de salida 1) los graves errores confirmados."),
    include: z.array(z.string()).default(["**/*"]).describe("Patrones glob de los archivos que se analizan."),
    exclude: z
      .array(z.string())
      .default(DEFAULT_EXCLUDE)
      .describe("Patrones glob que se ignoran. Reemplaza la lista por defecto: si la cambias, conserva lo que quieras seguir ignorando."),
    rules: z
      .record(z.string(), RuleOverrideSchema)
      .default({})
      .describe('Ajustes por regla, con su ID como clave (p. ej. "DEBUG-001": "off"). La lista de reglas está en el README.'),
    ai: z
      .object({
        enabled: z
          .boolean()
          .default(false)
          .describe("Solo informativo: la IA se activa al ejecutar con --ai o CODECHESS_AI=1, nunca desde este archivo."),
        /** ollama: modelo local, gratis (ADR-009). El agente de código no necesita proveedor (ADR-010). */
        provider: z
          .enum(["ollama"])
          .default("ollama")
          .describe("Proveedor de --ai. Por ahora solo ollama; tu agente de código no necesita proveedor."),
        /** Por defecto: el modelo recomendado para la memoria del equipo. */
        model: z
          .string()
          .optional()
          .describe("Modelo de Ollama (p. ej. qwen2.5-coder:14b). Sin definir, se usa el recomendado para tu memoria (ver ai doctor)."),
        /** Tope duro: la configuración viaja con el repo y no debe poder pedir prompts enormes. */
        maxInputTokens: z
          .number()
          .int()
          .positive()
          .max(200_000)
          .default(30_000)
          .describe("Presupuesto de tokens de entrada por commit (máximo 200000)."),
        exclude: z
          .array(z.string())
          .default([])
          .describe("Patrones glob que nunca se envían a la IA; se suman a las rutas sensibles (.env, claves…)."),
        ollama: z
          .object({
            /** Por defecto: OLLAMA_HOST o http://127.0.0.1:11434. */
            host: z
              .string()
              .optional()
              .describe("Host local de Ollama, sin ruta (por defecto http://127.0.0.1:11434). Uno remoto se define con OLLAMA_HOST."),
            /** Ventana de contexto que se pide a Ollama (tokens). */
            numCtx: z.number().int().min(4096).default(16_384).describe("Ventana de contexto que se pide a Ollama, en tokens."),
            batchSize: z
              .number()
              .int()
              .min(1)
              .max(40)
              .default(5)
              .describe("Jugadas por petición a Ollama. Lotes chicos responden antes y fallan menos; los que fallan se reintentan."),
            timeoutMinutes: z
              .number()
              .int()
              .min(1)
              .max(60)
              .default(10)
              .describe(
                "Tiempo máximo por petición a Ollama (cada lote), en minutos. Aparte, si el modelo tarda más de 5 minutos en empezar a responder, la conexión se corta.",
              ),
          })
          .strict()
          .prefault({})
          .describe("Opciones del modelo local con Ollama."),
      })
      .strict()
      .prefault({})
      .describe("Evaluación opcional con IA."),
    report: z
      .object({
        format: z
          .enum(["pretty", "json", "html"])
          .default("pretty")
          .describe("Formato por defecto de review: pretty (terminal), json o html."),
        language: z.enum(["es"]).default("es").describe("Idioma del reporte (por ahora solo español)."),
      })
      .strict()
      .prefault({})
      .describe("Salida del reporte."),
    limits: z
      .object({
        maxMovesPerGame: z.number().int().positive().default(50).describe("Máximo de movimientos (commits) por partida."),
        maxPliesPerMove: z.number().int().positive().default(40).describe("Máximo de jugadas (funciones, clases…) por movimiento."),
        maxChangedLinesPerMove: z
          .number()
          .int()
          .positive()
          .default(1500)
          .describe("Máximo de líneas cambiadas por movimiento."),
      })
      .strict()
      .prefault({})
      .describe("Límites para partidas grandes."),
  })
  .strict()
  .describe("Configuración de CodeChess (codechess.config.json, en la raíz del repositorio).");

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

/**
 * Contenido de `codechess.config.json` que escribe `init`: todas las opciones con sus
 * valores por defecto, tomados del propio esquema para que no se desfasen.
 */
export function defaultConfigFile(schemaUrl: string): Record<string, unknown> {
  const defaults = ConfigSchema.parse({});
  return { $schema: schemaUrl, ...defaults };
}

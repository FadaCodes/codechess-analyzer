/**
 * `codechess-analyzer ai doctor`: qué opciones de IA tiene este equipo (ADR-009).
 * Recomienda un modelo local según la memoria y comprueba Ollama y las credenciales.
 */
import { totalmem } from "node:os";
import { normalizeOllamaHost } from "./ollama.js";

export interface LocalModelTier {
  /** Memoria mínima (GB de RAM unificada en Mac con Apple Silicon, o VRAM de la GPU en Linux/Windows con NVIDIA). */
  minGb: number;
  model: string;
  /** Tamaño aproximado de descarga (GB). */
  sizeGb: number;
  note: string;
}

/**
 * Tabla de recomendaciones: ejemplos verificables en ollama.com/library.
 * Es el único lugar que hay que actualizar cuando salgan modelos mejores.
 */
export const LOCAL_MODEL_TIERS: readonly LocalModelTier[] = [
  { minGb: 64, model: "qwen2.5-coder:32b", sizeGb: 20, note: "con margen para contexto amplio; también caben modelos de ~70B" },
  { minGb: 32, model: "qwen2.5-coder:32b", sizeGb: 20, note: "la mejor calidad local razonable para revisar código" },
  { minGb: 24, model: "qwen2.5-coder:14b", sizeGb: 9, note: "buen equilibrio entre calidad y velocidad" },
  {
    minGb: 16,
    model: "qwen2.5-coder:7b",
    sizeGb: 4.7,
    note: "rápido; con otras aplicaciones cerradas puedes probar qwen2.5-coder:14b (~9 GB)",
  },
];

export function memoryGb(): number {
  return Math.round(totalmem() / 1024 ** 3);
}

/** null si el equipo tiene menos de 16 GB: ahí conviene tu agente de código. */
export function recommendLocalModel(gb: number): LocalModelTier | null {
  return LOCAL_MODEL_TIERS.find((t) => gb >= t.minGb) ?? null;
}

export interface OllamaStatus {
  reachable: boolean;
  host: string;
  version?: string;
  models: string[];
}

export async function checkOllama(host: string | undefined, fetchImpl: typeof fetch = fetch): Promise<OllamaStatus> {
  const base = normalizeOllamaHost(host);
  try {
    const signal = AbortSignal.timeout(2000);
    const [tags, version] = await Promise.all([
      fetchImpl(`${base}/api/tags`, { signal }).then((r) => r.json() as Promise<{ models?: Array<{ name: string }> }>),
      fetchImpl(`${base}/api/version`, { signal })
        .then((r) => r.json() as Promise<{ version?: string }>)
        .catch(() => ({ version: undefined })),
    ]);
    return {
      reachable: true,
      host: base,
      ...(version.version ? { version: version.version } : {}),
      models: (tags.models ?? []).map((m) => m.name),
    };
  } catch {
    return { reachable: false, host: base, models: [] };
  }
}

export interface DoctorReport {
  memoryGb: number;
  recommendation: LocalModelTier | null;
  ollama: OllamaStatus;
  /**
   * ¿Hay credenciales de la API de Anthropic en el entorno? CodeChess no las usa, pero
   * Claude Code sí: cobraría la skill por API en lugar de usar el plan del usuario.
   */
  anthropicCredentials: boolean;
}

export async function diagnose(opts: {
  memoryGb?: number;
  ollamaHost?: string;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
}): Promise<DoctorReport> {
  const gb = opts.memoryGb ?? memoryGb();
  const env = opts.env ?? process.env;
  return {
    memoryGb: gb,
    recommendation: recommendLocalModel(gb),
    ollama: await checkOllama(opts.ollamaHost ?? env.OLLAMA_HOST, opts.fetchImpl),
    anthropicCredentials: Boolean(env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN),
  };
}

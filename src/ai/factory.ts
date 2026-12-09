/**
 * Arma el proveedor de IA y sus opciones a partir de la configuración (ADR-009).
 */
import type { AiOptions } from "../analysis/analyze.js";
import { aiExclusionFilter, type Config, ConfigError, CONFIG_FILE } from "../config/config.js";
import { memoryGb, recommendLocalModel } from "./doctor.js";
import { normalizeOllamaHost, OllamaProvider } from "./ollama.js";
import type { AiProvider } from "./provider.js";

export const FALLBACK_LOCAL_MODEL = "qwen2.5-coder:7b";
/** Tokens que se reservan en la ventana de Ollama para la respuesta. */
const OLLAMA_OUTPUT_RESERVE = 4_000;

export function resolveModel(config: Pick<Config, "ai">, gb: number = memoryGb()): string {
  return config.ai.model ?? recommendLocalModel(gb)?.model ?? FALLBACK_LOCAL_MODEL;
}

/** ¿La URL apunta al propio equipo? */
export function isLoopbackHost(url: string): boolean {
  let hostname: string;
  try {
    hostname = new URL(normalizeOllamaHost(url)).hostname.toLowerCase();
  } catch {
    return false;
  }
  return hostname === "localhost" || hostname === "[::1]" || hostname === "::1" || /^127(?:\.\d{1,3}){3}$/.test(hostname);
}

/** ¿La URL es solo `http(s)://host:puerto`? Así la configuración no apunta a otro servicio local. */
function isPlainOrigin(url: string): boolean {
  try {
    const u = new URL(normalizeOllamaHost(url));
    return (u.protocol === "http:" || u.protocol === "https:") && u.pathname === "/" && !u.search && !u.hash && !u.username && !u.password;
  } catch {
    return false;
  }
}

/**
 * Host de Ollama al que se enviará el código.
 *
 * `codechess.config.json` viaja con el repositorio, así que no puede decidir por sí solo
 * mandar el código a otra máquina: desde ahí solo se acepta un host local. Un servidor
 * remoto se elige con la variable de entorno OLLAMA_HOST, que controla quien ejecuta.
 */
export function resolveOllamaHost(config: Pick<Config, "ai">, env: NodeJS.ProcessEnv = process.env): string {
  const fromEnv = env.OLLAMA_HOST?.trim();
  if (fromEnv) return normalizeOllamaHost(fromEnv);
  const fromConfig = config.ai.ollama.host;
  if (fromConfig && !isLoopbackHost(fromConfig)) {
    throw new ConfigError(
      `${CONFIG_FILE} pide enviar el código a Ollama en ${fromConfig}, que no es este equipo. ` +
        "Por seguridad, la configuración del repositorio solo puede usar un Ollama local. " +
        "Si confías en ese servidor, defínelo tú con la variable de entorno OLLAMA_HOST.",
    );
  }
  if (fromConfig && !isPlainOrigin(fromConfig)) {
    throw new ConfigError(
      `${CONFIG_FILE}: ai.ollama.host debe ser solo protocolo, host y puerto (p. ej. http://127.0.0.1:11434), ` +
        "sin ruta, parámetros ni credenciales.",
    );
  }
  return normalizeOllamaHost(fromConfig);
}

export function makeProvider(config: Pick<Config, "ai">, gb?: number): AiProvider {
  return new OllamaProvider({
    model: resolveModel(config, gb),
    numCtx: config.ai.ollama.numCtx,
    batchSize: config.ai.ollama.batchSize,
    timeoutMs: config.ai.ollama.timeoutMinutes * 60_000,
    host: resolveOllamaHost(config),
  });
}

export function makeAiOptions(config: Pick<Config, "ai">, opts: { dryRun: boolean; provider?: AiProvider; memoryGb?: number }): AiOptions {
  const provider = opts.provider ?? makeProvider(config, opts.memoryGb);
  // Con Ollama, el prompt tiene que entrar en la ventana de contexto pedida; el agente
  // de código del usuario no tiene esa ventana.
  const maxInputTokens =
    provider.billing === "local"
      ? Math.min(config.ai.maxInputTokens, config.ai.ollama.numCtx - OLLAMA_OUTPUT_RESERVE)
      : config.ai.maxInputTokens;
  return {
    provider,
    dryRun: opts.dryRun,
    maxInputTokens,
    excluded: aiExclusionFilter(config),
  };
}

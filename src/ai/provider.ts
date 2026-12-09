/**
 * Proveedores de IA (ADR-009, ADR-010, ADR-011): un modelo local con Ollama o el agente
 * de código del usuario. Ninguno cobra a través de CodeChess.
 */
import type { AiMoveInput } from "./context.js";
import type { AiResponse } from "./schema.js";
import type { TokenUsage } from "./tokens.js";

export interface AiMoveResult {
  response: AiResponse;
  usage: TokenUsage;
}

/**
 * Dónde corre la evaluación: en el equipo (Ollama) o en el agente de código del
 * usuario (intercambio por archivos, ADR-010). Determina cómo se informa.
 */
export type AiBilling = "local" | "agent";

/** Fases de una petición al modelo, para mostrar el progreso. */
export type AiCallEvent =
  /** Petición enviada: el modelo se carga (la primera vez) y lee el código. */
  | { type: "waiting" }
  /** Llegan fragmentos de la respuesta. */
  | { type: "generating"; outputTokens: number }
  /** Respuesta completa: se comprueba el formato. */
  | { type: "validating" };

export interface AiCallHooks {
  onProgress?: (event: AiCallEvent) => void;
  /** 0 en el primer intento. En un reintento, el proveedor varía la generación. */
  attempt?: number;
}

export interface AiProvider {
  readonly name: string;
  readonly model: string;
  readonly billing: AiBilling;
  /**
   * Máximo de jugadas por petición. Si está definido, las jugadas de un movimiento se
   * envían en lotes y los lotes fallidos se reintentan; si no, una petición por movimiento.
   */
  readonly maxPliesPerRequest?: number | undefined;
  evaluateMove(input: AiMoveInput, hooks?: AiCallHooks): Promise<AiMoveResult>;
}

export type AiErrorKind = "truncated" | "invalid-output" | "network" | "timeout" | "not-found" | "api";

/** Errores tras los cuales no tiene sentido intentar con el resto de los movimientos. */
export const FATAL_AI_ERRORS: ReadonlySet<AiErrorKind> = new Set(["network", "timeout", "not-found"]);

export class AiError extends Error {
  override name = "AiError";
  constructor(
    readonly kind: AiErrorKind,
    message: string,
  ) {
    super(message);
  }
}

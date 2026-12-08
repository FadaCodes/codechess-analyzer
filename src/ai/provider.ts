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

export interface AiProvider {
  readonly name: string;
  readonly model: string;
  readonly billing: AiBilling;
  evaluateMove(input: AiMoveInput): Promise<AiMoveResult>;
}

export type AiErrorKind = "truncated" | "invalid-output" | "network" | "not-found" | "api";

/** Errores tras los cuales no tiene sentido intentar con el resto de los movimientos. */
export const FATAL_AI_ERRORS: ReadonlySet<AiErrorKind> = new Set(["network", "not-found"]);

export class AiError extends Error {
  override name = "AiError";
  constructor(
    readonly kind: AiErrorKind,
    message: string,
  ) {
    super(message);
  }
}

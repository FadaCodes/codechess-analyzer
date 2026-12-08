/**
 * Conteo de tokens: el presupuesto de entrada que se envía al modelo y el uso que
 * informa el proveedor. CodeChess no cobra ni llama a APIs de pago (ADR-011).
 */

export interface TokenUsage {
  input: number;
  output: number;
}

export const EMPTY_USAGE: TokenUsage = { input: 0, output: 0 };

export function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return { input: a.input + b.input, output: a.output + b.output };
}

/** Aproximación de tokens sin llamar a ningún modelo (~3,5 caracteres por token en código). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3.5);
}

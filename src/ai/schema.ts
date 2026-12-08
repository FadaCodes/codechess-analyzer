/**
 * Contrato de la respuesta de la IA (ADR-008). Se usa como salida estructurada
 * (`output_config.format`), así que se mantiene simple: sin refinamientos ni
 * rangos numéricos. Las validaciones de dominio (tope de confianza, líneas
 * dentro de la jugada) se aplican al fusionar (merge.ts).
 */
import { z } from "zod";
import { MoveNatureSchema } from "../core/schema.js";

export const AI_CATEGORIES = [
  "correctness",
  "security",
  "robustness",
  "performance",
  "maintainability",
  "testing",
  "compatibility",
] as const;

export const AiFindingSchema = z.object({
  /** Línea del archivo NUEVO donde está el problema (numeración del diff enviado). */
  line: z.number().int(),
  severity: z.enum(["low", "medium", "high", "critical"]),
  category: z.enum(AI_CATEGORIES),
  title: z.string(),
  explanation: z.string(),
  evidence: z.string(),
  suggestion: z.string(),
  /** 0 a 1. CodeChess la limita a 0.7 (ADR-002). */
  confidence: z.number(),
});

export const AiPlySchema = z.object({
  plyId: z.string(),
  natures: z.array(MoveNatureSchema),
  /** Una frase que resume el veredicto sobre la jugada. */
  verdict: z.string(),
  bestMove: z.object({
    gap: z.enum(["none", "minor", "significant", "severe"]),
    description: z.string(),
    /** Código de la mejor jugada, o "" si lo jugado ya es la mejor jugada o no hay un arreglo breve. */
    code: z.string(),
  }),
  findings: z.array(AiFindingSchema),
});

export const AiResponseSchema = z.object({
  plies: z.array(AiPlySchema),
});

export type AiFinding = z.infer<typeof AiFindingSchema>;
export type AiPly = z.infer<typeof AiPlySchema>;
export type AiResponse = z.infer<typeof AiResponseSchema>;

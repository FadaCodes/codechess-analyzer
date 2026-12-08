/**
 * Contratos de datos de CodeChess (ADR-001, ADR-002).
 * Zod es la única fuente de verdad: los tipos TS y el JSON Schema publicado
 * se derivan de aquí.
 */
import { z } from "zod";

export const ClassificationSchema = z.enum([
  "excellent",
  "good",
  "neutral",
  "dubious",
  "mistake",
  "blunder",
  "unrated",
]);
export type Classification = z.infer<typeof ClassificationSchema>;

/** Orden de mejor a peor; `unrated` queda fuera de la escala. */
export const CLASSIFICATION_ORDER = [
  "excellent",
  "good",
  "neutral",
  "dubious",
  "mistake",
  "blunder",
] as const satisfies readonly Classification[];

export const MoveNatureSchema = z.enum(["feature", "corrective", "refactoring", "prophylactic"]);
export type MoveNature = z.infer<typeof MoveNatureSchema>;

export const SeveritySchema = z.enum(["info", "low", "medium", "high", "critical"]);
export type Severity = z.infer<typeof SeveritySchema>;

/** Pesos de severidad para el cálculo de pérdida (ADR-002, decisión 3). */
export const SEVERITY_WEIGHT: Record<Severity, number> = {
  info: 0,
  low: 10,
  medium: 30,
  high: 60,
  critical: 100,
};

const unit = z.number().min(0).max(1);

/**
 * Arreglo automático propuesto por una regla determinista: ediciones por línea
 * sobre el archivo "después" (`text: null` borra la línea). Ver ADR-007.
 */
export const FixSchema = z.object({
  description: z.string().min(1),
  edits: z
    .array(
      z.object({
        line: z.number().int().min(1),
        text: z.string().nullable(),
      }),
    )
    .min(1),
});
export type Fix = z.infer<typeof FixSchema>;

export const LineRangeSchema = z
  .object({
    startLine: z.number().int().min(1),
    endLine: z.number().int().min(1),
  })
  .refine((r) => r.endLine >= r.startLine, { message: "endLine debe ser >= startLine" });
export type LineRange = z.infer<typeof LineRangeSchema>;

export const AnalysisFindingSchema = z
  .object({
    id: z.string().min(1),
    ruleId: z.string().optional(),
    provider: z.enum(["static", "ai"]),
    kind: z.enum(["negative", "positive"]),
    filePath: z.string().min(1),
    range: LineRangeSchema,
    severity: SeveritySchema,
    confidence: unit,
    impact: unit,
    confirmed: z.boolean(),
    evidence: z.string().min(1),
    explanation: z.string().min(1),
    suggestion: z.string().optional(),
    fix: FixSchema.optional(),
  })
  .refine((f) => f.provider === "static" || f.ruleId === undefined || f.ruleId.startsWith("AI-"), {
    message: "Los hallazgos de IA solo pueden usar ruleId con prefijo AI-",
  })
  .refine((f) => f.provider === "static" || f.confidence <= 0.7, {
    message: "La confianza de un hallazgo de IA no puede superar 0.7 (ADR-002)",
  })
  .refine((f) => !f.confirmed || (f.provider === "static" && f.confidence >= 0.9), {
    message: "Solo un hallazgo estático con confianza >= 0.9 puede estar confirmado (ADR-002)",
  });
export type AnalysisFinding = z.infer<typeof AnalysisFindingSchema>;

export const BestMoveSchema = z.object({
  description: z.string().min(1),
  code: z.string().optional(),
  gap: z.enum(["none", "minor", "significant", "severe"]),
});
export type BestMove = z.infer<typeof BestMoveSchema>;

/** Jugada: símbolo modificado dentro de un archivo (ADR-001). */
export const PlySchema = z.object({
  id: z.string().min(1),
  filePath: z.string().min(1),
  symbol: z.string().min(1),
  symbolKind: z.enum([
    "function",
    "method",
    "class",
    "property",
    "interface",
    "type",
    "enum",
    "variable",
    "statement",
    "hunk",
    "file-deleted",
  ]),
  /** Rango en el archivo nuevo (o en el anterior si el archivo fue borrado). */
  range: LineRangeSchema,
  addedLines: z.array(z.number().int().min(1)),
  removedLines: z.array(z.number().int().min(1)),
  classification: ClassificationSchema,
  natures: z.array(MoveNatureSchema),
  loss: z.number().min(0).max(100),
  findings: z.array(AnalysisFindingSchema),
  bestMove: BestMoveSchema.optional(),
});
export type Ply = z.infer<typeof PlySchema>;

/** Movimiento: un commit, o el área staged (ADR-001). */
export const MoveSchema = z.object({
  sha: z.string().min(1),
  message: z.string(),
  classification: ClassificationSchema,
  natures: z.array(MoveNatureSchema),
  plies: z.array(PlySchema),
  partial: z.boolean(),
  /** Hallazgos negativos omitidos por un comentario `codechess-ignore` (ADR-004 §2). */
  suppressions: z.array(
    z.object({
      ruleId: z.string(),
      filePath: z.string(),
      line: z.number().int().min(1),
      reason: z.string().min(1),
    }),
  ),
});
export type Move = z.infer<typeof MoveSchema>;

export const GameSchema = z.object({
  schemaVersion: z.literal(1),
  base: z.string(),
  head: z.string(),
  moves: z.array(MoveSchema),
  accuracy: z.number().min(0).max(100),
  keyMoments: z.array(
    z.object({
      moveSha: z.string(),
      plyId: z.string(),
      reason: z.enum(["biggest-loss", "best-move"]),
    }),
  ),
  verdict: z.enum(["allow", "warn", "block"]),
});
export type Game = z.infer<typeof GameSchema>;

/** JSON Schema publicable de la salida `--format json`. */
export function gameJsonSchema(): unknown {
  return z.toJSONSchema(GameSchema, { unrepresentable: "any" });
}

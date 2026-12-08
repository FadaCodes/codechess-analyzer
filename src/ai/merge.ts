/**
 * Fusión de la evaluación de la IA con el análisis determinista (ADR-002, ADR-008).
 *
 * - Los hallazgos de la IA nunca están confirmados y su confianza se limita a 0.7.
 * - Si una regla determinista ya reportó algo en la misma línea, gana la regla.
 * - La IA aporta la mejor jugada (brecha) y la naturaleza con prioridad máxima.
 * - La clasificación se recalcula con la tabla de ADR-002 (incluidas las filas de IA).
 */
import { classifyPly, classifyMove, moveNatures } from "../core/evaluate.js";
import type { AnalysisFinding, Move, MoveNature, Ply } from "../core/schema.js";
import type { AiPly, AiResponse } from "./schema.js";

export const AI_CONFIDENCE_CAP = 0.7;

/**
 * Límites a lo que se toma de la respuesta: viene de un modelo o de un archivo que
 * escribió un agente, y termina en el reporte y la terminal.
 */
export const AI_LIMITS = { findingsPerPly: 20, text: 2_000, code: 8_000 } as const;

function cap(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max)}…`;
}

function confidenceOf(value: number): number {
  return Number.isFinite(value) ? Math.min(Math.max(value, 0), AI_CONFIDENCE_CAP) : 0;
}

export interface MergeStats {
  /** Hallazgos de IA incorporados. */
  added: number;
  /** Hallazgos de IA descartados por coincidir con una regla determinista. */
  duplicates: number;
  /** Jugadas de la respuesta que no existen en el movimiento. */
  unknownPlies: number;
}

function clampLine(line: number, ply: Ply): number {
  if (!Number.isFinite(line)) return ply.range.startLine;
  return Math.min(Math.max(Math.round(line), ply.range.startLine), ply.range.endLine);
}

function toFindings(ai: AiPly, ply: Ply, impactOf: (ply: Ply) => number, stats: MergeStats): AnalysisFinding[] {
  const staticLines = new Set(
    ply.findings.filter((f) => f.provider === "static" && f.kind === "negative").map((f) => f.range.startLine),
  );
  const out: AnalysisFinding[] = [];
  ai.findings.slice(0, AI_LIMITS.findingsPerPly).forEach((f, i) => {
    const line = clampLine(f.line, ply);
    if (staticLines.has(line)) {
      stats.duplicates++;
      return;
    }
    const ruleId = `AI-${f.category.toUpperCase()}`;
    out.push({
      id: `${ruleId}:${ply.filePath}:${line}:${i}`,
      ruleId,
      provider: "ai",
      kind: "negative",
      filePath: ply.filePath,
      range: { startLine: line, endLine: line },
      severity: f.severity,
      confidence: confidenceOf(f.confidence),
      impact: impactOf(ply),
      confirmed: false,
      evidence: cap(f.evidence || f.title, AI_LIMITS.text),
      explanation: cap(`${f.title}. ${f.explanation}`.trim(), AI_LIMITS.text),
      ...(f.suggestion ? { suggestion: cap(f.suggestion, AI_LIMITS.text) } : {}),
    });
    stats.added++;
  });
  return out;
}

function mergeNatures(ai: readonly MoveNature[], current: readonly MoveNature[], isTest: boolean): MoveNature[] {
  // Una jugada en un test sigue siendo profiláctica aunque la IA diga otra cosa (ADR-002).
  const ordered = isTest ? ["prophylactic" as const, ...ai, ...current] : [...ai, ...current];
  return [...new Set(ordered)];
}

export function mergeAi(
  move: Move,
  response: AiResponse,
  ctx: { impactOf: (ply: Ply) => number; isTest: (path: string) => boolean },
): { move: Move; stats: MergeStats } {
  const stats: MergeStats = { added: 0, duplicates: 0, unknownPlies: 0 };
  const byId = new Map(response.plies.map((p) => [p.plyId, p]));
  const known = new Set(move.plies.map((p) => p.id));
  stats.unknownPlies = response.plies.filter((p) => !known.has(p.plyId)).length;

  const plies = move.plies.map((ply): Ply => {
    const ai = byId.get(ply.id);
    if (!ai) return ply;
    const findings = [...ply.findings, ...toFindings(ai, ply, ctx.impactOf, stats)];
    const natures = mergeNatures(ai.natures, ply.natures, ctx.isTest(ply.filePath));
    const bestMove = {
      description: cap(ai.bestMove.description, AI_LIMITS.text),
      gap: ai.bestMove.gap,
      // Un código más largo que el límite no es "breve": se descarta en lugar de cortarlo a medias.
      ...(ai.bestMove.code.trim() && ai.bestMove.code.length <= AI_LIMITS.code ? { code: ai.bestMove.code } : {}),
    };
    const { classification, loss } = classifyPly(findings, { bestMove, natures });
    return { ...ply, findings, natures, bestMove, classification, loss };
  });

  return {
    move: { ...move, plies, classification: classifyMove(plies), natures: moveNatures(plies) },
    stats,
  };
}

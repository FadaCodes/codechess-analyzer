/**
 * Evaluación (ADR-002): pérdida, clasificación, naturaleza, precisión y
 * política de bloqueo. Funciones puras, sin dependencias de git ni del AST.
 */
import {
  type AnalysisFinding,
  type BestMove,
  CLASSIFICATION_ORDER,
  type Classification,
  type Game,
  type Move,
  type MoveNature,
  type Ply,
  SEVERITY_WEIGHT,
} from "./schema.js";

export const THRESHOLDS = {
  /** pérdida ≥ mistake → Error */
  mistake: 30,
  /** pérdida ≥ dubious → Dudoso */
  dubious: 12,
} as const;

export type PolicyMode = "advisory" | "balanced";

export interface RuleMeta {
  natures?: readonly MoveNature[];
  blocking: boolean;
}
export type RuleRegistry = ReadonlyMap<string, RuleMeta>;

// ---------------------------------------------------------------------------
// Pérdida y clasificación
// ---------------------------------------------------------------------------

/** pérdida(h) = peso(severidad) × confianza × (0.5 + 0.5 × impacto) */
export function findingLoss(f: AnalysisFinding): number {
  if (f.kind !== "negative") return 0;
  return SEVERITY_WEIGHT[f.severity] * f.confidence * (0.5 + 0.5 * f.impact);
}

/** Peso de la brecha con la mejor jugada (ADR-002, decisión 4). */
export const GAP_WEIGHT: Record<BestMove["gap"], number> = { none: 0, minor: 10, significant: 30, severe: 60 };
/** Confianza máxima de cualquier evaluación de IA (ADR-002). */
export const AI_MAX_CONFIDENCE = 0.7;

export function gapLoss(bestMove: Pick<BestMove, "gap"> | undefined): number {
  return bestMove ? GAP_WEIGHT[bestMove.gap] * AI_MAX_CONFIDENCE : 0;
}

export function plyLoss(findings: readonly AnalysisFinding[], bestMove?: Pick<BestMove, "gap">): number {
  return Math.round(Math.max(0, gapLoss(bestMove), ...findings.map(findingLoss)) * 10) / 10;
}

export interface AiSignals {
  bestMove?: BestMove;
  natures?: readonly MoveNature[];
}

/** Tabla de clasificación de ADR-002 (decisión 4). Las filas 4 y 5 usan la evaluación de la IA si existe. */
export function classifyPly(
  findings: readonly AnalysisFinding[],
  ai: AiSignals = {},
): { classification: Classification; loss: number } {
  const loss = plyLoss(findings, ai.bestMove);
  const negatives = findings.filter((f) => f.kind === "negative");
  // 1. Solo un hallazgo determinista confirmado puede ser grave error (la IA nunca confirma).
  if (negatives.some((f) => f.confirmed && f.severity === "critical")) return { classification: "blunder", loss };
  if (loss >= THRESHOLDS.mistake) return { classification: "mistake", loss };
  if (loss >= THRESHOLDS.dubious) return { classification: "dubious", loss };
  const hasRelevantNegative = negatives.some((f) => f.severity !== "info");
  const gap = ai.bestMove?.gap;
  // 4. Excelente: es la mejor jugada y corrige o previene algo, con explicación.
  if (
    gap === "none" &&
    !hasRelevantNegative &&
    (ai.natures ?? []).some((n) => n === "corrective" || n === "prophylactic") &&
    (ai.bestMove?.description.trim().length ?? 0) > 0
  ) {
    return { classification: "excellent", loss };
  }
  // 5. Bueno: la IA no ve una alternativa claramente mejor, o hay una regla positiva.
  const hasPositive = findings.some((f) => f.kind === "positive");
  if ((gap === "none" || gap === "minor" || hasPositive) && !hasRelevantNegative) return { classification: "good", loss };
  return { classification: "neutral", loss };
}

// ---------------------------------------------------------------------------
// Naturaleza
// ---------------------------------------------------------------------------

const COMMIT_TYPE_NATURE: Record<string, MoveNature> = {
  feat: "feature",
  fix: "corrective",
  refactor: "refactoring",
  perf: "refactoring",
  style: "refactoring",
  test: "prophylactic",
};

/** Naturaleza según el prefijo de Conventional Commits (`fix(api): ...`). */
export function natureFromCommit(message: string): MoveNature | undefined {
  const m = /^(\w+)(?:\([^)]*\))?!?:/.exec(message.trim());
  return m ? COMMIT_TYPE_NATURE[m[1]!.toLowerCase()] : undefined;
}

export interface NatureContext {
  commitMessage: string;
  /** El símbolo no existía antes del movimiento. */
  isNewSymbol: boolean;
  /** La jugada está en un archivo de test. */
  isTest: boolean;
}

/**
 * Fuentes en orden de prioridad (ADR-002, decisión 2, revisada en fase 1):
 * 1. Jugada en un archivo de test → prophylactic.
 * 2. Prefijo `fix:` → corrective (intención explícita del autor).
 * 3. Naturalezas de las reglas positivas.
 * 4. Resto de prefijos de Conventional Commits.
 * 5. Sin señales: feature (símbolo nuevo) o refactoring.
 */
export function plyNatures(
  findings: readonly AnalysisFinding[],
  registry: RuleRegistry,
  ctx: NatureContext,
): MoveNature[] {
  const out: MoveNature[] = [];
  const add = (n: MoveNature | undefined) => {
    if (n && !out.includes(n)) out.push(n);
  };
  const fromCommit = natureFromCommit(ctx.commitMessage);

  if (ctx.isTest) add("prophylactic");
  if (fromCommit === "corrective") add(fromCommit);
  for (const f of findings) {
    if (f.kind !== "positive" || !f.ruleId) continue;
    for (const n of registry.get(f.ruleId)?.natures ?? []) add(n);
  }
  add(fromCommit);
  if (out.length === 0) add(ctx.isNewSymbol ? "feature" : "refactoring");
  return out;
}

// ---------------------------------------------------------------------------
// Movimiento y partida
// ---------------------------------------------------------------------------

const RANK = new Map<Classification, number>(CLASSIFICATION_ORDER.map((c, i) => [c, i]));
const NEGATIVE: ReadonlySet<Classification> = new Set(["dubious", "mistake", "blunder"]);
const POSITIVE: ReadonlySet<Classification> = new Set(["excellent", "good"]);

/** ADR-001: peor jugada negativa; si no hay, mejor positiva; si no, neutral. */
export function classifyMove(plies: readonly Pick<Ply, "classification">[]): Classification {
  const rated = plies.map((p) => p.classification).filter((c) => c !== "unrated");
  if (rated.length === 0) return "unrated";
  const byRank = (a: Classification, b: Classification) => RANK.get(a)! - RANK.get(b)!;
  const negatives = rated.filter((c) => NEGATIVE.has(c)).sort(byRank);
  if (negatives.length > 0) return negatives.at(-1)!;
  const positives = rated.filter((c) => POSITIVE.has(c)).sort(byRank);
  return positives[0] ?? "neutral";
}

/** Naturalezas del movimiento: las principales de sus jugadas, ordenadas por frecuencia. */
export function moveNatures(plies: readonly Pick<Ply, "natures">[]): MoveNature[] {
  const count = new Map<MoveNature, number>();
  for (const p of plies) {
    const primary = p.natures[0];
    if (primary) count.set(primary, (count.get(primary) ?? 0) + 1);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n);
}

/** precisión % = 100 × (1 − Σ pérdida / (N × 100)) */
export function accuracy(plies: readonly Pick<Ply, "loss" | "classification">[]): number {
  const rated = plies.filter((p) => p.classification !== "unrated");
  if (rated.length === 0) return 100;
  const total = rated.reduce((s, p) => s + p.loss, 0);
  return Math.round(1000 * (1 - total / (rated.length * 100))) / 10;
}

export function keyMoments(moves: readonly Move[], limit = 3): Game["keyMoments"] {
  return moves
    .flatMap((m) => m.plies.map((p) => ({ moveSha: m.sha, plyId: p.id, loss: p.loss })))
    .filter((x) => x.loss > 0)
    .sort((a, b) => b.loss - a.loss)
    .slice(0, limit)
    .map(({ moveSha, plyId }) => ({ moveSha, plyId, reason: "biggest-loss" as const }));
}

// ---------------------------------------------------------------------------
// Política
// ---------------------------------------------------------------------------

/** Hallazgos que bloquean en modo balanced: estáticos, confirmados, críticos y de regla bloqueable. */
export function blockingFindings(moves: readonly Move[], registry: RuleRegistry): AnalysisFinding[] {
  return moves
    .flatMap((m) => m.plies.flatMap((p) => p.findings))
    .filter(
      (f) =>
        f.provider === "static" &&
        f.kind === "negative" &&
        f.confirmed &&
        f.severity === "critical" &&
        f.ruleId !== undefined &&
        registry.get(f.ruleId)?.blocking === true,
    );
}

export function verdict(moves: readonly Move[], mode: PolicyMode, registry: RuleRegistry): Game["verdict"] {
  if (mode === "balanced" && blockingFindings(moves, registry).length > 0) return "block";
  const anyNegative = moves.some((m) => m.plies.some((p) => NEGATIVE.has(p.classification)));
  return anyNegative ? "warn" : "allow";
}

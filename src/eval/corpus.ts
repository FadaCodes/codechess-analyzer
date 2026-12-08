/**
 * Evaluación de CodeChess contra el corpus etiquetado (corpus/README.md).
 * Mide recall de reglas, falsos positivos prohibidos y concordancia de la
 * clasificación con las etiquetas humanas (ADR-005, criterios Q1–Q6).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type AiMoveReport, type AiOptions, type AiReport, evaluateMove, evaluateMoveWithAi } from "../analysis/analyze.js";
import { AiError, FATAL_AI_ERRORS } from "../ai/provider.js";
import { addUsage, EMPTY_USAGE } from "../ai/tokens.js";
import { z } from "zod";
import {
  CLASSIFICATION_ORDER,
  type Classification,
  ClassificationSchema,
  type Move,
  type MoveNature,
  MoveNatureSchema,
} from "../core/schema.js";
import { diffDirectories } from "../git/repo.js";
import { isAnalyzable } from "../plies/build-plies.js";
import { collectFile, type CollectedMove } from "../plies/collect.js";

interface ExpectedEvaluation {
  classification: Classification;
  natures: MoveNature[];
}

interface ExpectedPly extends ExpectedEvaluation {
  file: string;
  symbol: string;
  expectedRules?: string[];
  forbiddenRules?: string[];
}

export interface CaseMeta {
  id: string;
  title: string;
  split: "calibration" | "test";
  commitMessage: string;
  ambiguous: boolean;
  reviewed: boolean;
  expected: { move: ExpectedEvaluation; plies: ExpectedPly[] };
}

export interface PlyResult {
  file: string;
  symbol: string;
  found: boolean;
  expected: Classification;
  actual: Classification | null;
  expectedNature: MoveNature | undefined;
  actualNature: MoveNature | undefined;
  expectedRules: string[];
  missingRules: string[];
  forbiddenFired: string[];
}

export interface CaseResult {
  id: string;
  title: string;
  split: CaseMeta["split"];
  ambiguous: boolean;
  reviewed: boolean;
  expected: Classification;
  actual: Classification;
  plies: PlyResult[];
  move: Move;
  ai?: AiMoveReport;
}

export interface Ratio {
  hit: number;
  total: number;
}

export interface CorpusMetrics {
  cases: number;
  ruleRecall: Ratio;
  forbiddenViolations: number;
  moveExact: Ratio;
  moveWithinOne: Ratio;
  plyExact: Ratio;
  plyWithinOne: Ratio;
  naturePrimary: Ratio;
  /** Q6: casos etiquetados mistake/blunder clasificados como good/excellent. */
  negativeAsPositive: number;
  unmappedPlies: number;
}

const RANK = new Map<Classification, number>(CLASSIFICATION_ORDER.map((c, i) => [c, i]));

export function distance(a: Classification, b: Classification | null): number {
  if (b === null || a === "unrated" || b === "unrated") return Infinity;
  return Math.abs(RANK.get(a)! - RANK.get(b)!);
}

/** Equivalente en Zod de corpus/schema/case.schema.json (lo necesario para evaluar). */
const EvaluationSchema = z.object({
  classification: ClassificationSchema.exclude(["unrated"]),
  natures: z.array(MoveNatureSchema).min(1),
});
const CaseMetaSchema = z.object({
  id: z.string().regex(/^C\d{3}$/),
  title: z.string().min(1),
  split: z.enum(["calibration", "test"]),
  commitMessage: z.string(),
  ambiguous: z.boolean(),
  reviewed: z.boolean(),
  expected: z.object({
    move: EvaluationSchema,
    plies: z
      .array(
        EvaluationSchema.extend({
          file: z.string().min(1),
          symbol: z.string().min(1),
          expectedRules: z.array(z.string()).optional(),
          forbiddenRules: z.array(z.string()).optional(),
          bestMove: z.string().min(1),
          rationale: z.string().min(1),
        }),
      )
      .min(1),
  }),
});

export async function loadCase(dir: string): Promise<{ meta: CaseMeta; move: CollectedMove }> {
  const raw: unknown = JSON.parse(readFileSync(join(dir, "case.json"), "utf8"));
  const parsed = CaseMetaSchema.safeParse(raw);
  if (!parsed.success) {
    const pending = JSON.stringify(raw).includes('"PENDIENTE"') ? " (¿un candidato sin etiquetar?)" : "";
    throw new Error(`Caso inválido en ${dir}${pending}:\n${z.prettifyError(parsed.error)}`);
  }
  const meta = parsed.data as CaseMeta;
  return { meta, move: await moveFromDirectories(dir, meta.id, meta.commitMessage) };
}

/** Arma un movimiento comparando `<dir>/before` y `<dir>/after`. */
export async function moveFromDirectories(dir: string, sha: string, message: string): Promise<CollectedMove> {
  const read = (side: "before" | "after", path: string | null) => {
    if (path === null) return null;
    const full = join(dir, side, path);
    return existsSync(full) ? readFileSync(full, "utf8") : null;
  };
  const diffs = await diffDirectories(dir, "before", "after");
  const files = diffs
    .filter((f) => !f.binary && f.hunks.length > 0 && isAnalyzable(f.newPath ?? f.oldPath!))
    .map((f) =>
      collectFile({
        filePath: f.newPath ?? f.oldPath!,
        status: f.status,
        before: read("before", f.oldPath),
        after: read("after", f.newPath),
        hunks: f.hunks,
      }),
    );
  return { sha, message, files, skipped: [] };
}

export async function evaluateCase(dir: string, opts: { ai?: AiOptions } = {}): Promise<CaseResult> {
  const { meta, move } = await loadCase(dir);
  let { move: evaluated } = evaluateMove(move, join(dir, "after"), { mode: "advisory" });
  let aiReport: AiMoveReport | undefined;
  if (opts.ai) {
    try {
      const r = await evaluateMoveWithAi(move, evaluated, opts.ai);
      evaluated = r.move;
      aiReport = r.report;
    } catch (err) {
      if (!(err instanceof AiError)) throw err;
      aiReport = {
        sha: meta.id,
        input: { sha: meta.id, message: "", imports: [], plies: [], omitted: [], redactions: 0 },
        estimate: { inputTokens: 0 },
        error: { kind: err.kind, message: err.message },
      };
    }
  }

  const plies: PlyResult[] = meta.expected.plies.map((exp) => {
    const ply = evaluated.plies.find((p) => p.filePath === exp.file && p.symbol === exp.symbol);
    const fired = new Set(ply?.findings.map((f) => f.ruleId).filter((r): r is string => r !== undefined) ?? []);
    const firedNegative = ply?.findings.filter((f) => f.kind === "negative").map((f) => f.ruleId!) ?? [];
    const forbiddenFired = (exp.forbiddenRules ?? []).flatMap((r) =>
      r === "*negative" ? firedNegative : fired.has(r) ? [r] : [],
    );
    return {
      file: exp.file,
      symbol: exp.symbol,
      found: ply !== undefined,
      expected: exp.classification,
      actual: ply?.classification ?? null,
      expectedNature: exp.natures[0],
      actualNature: ply?.natures[0],
      expectedRules: exp.expectedRules ?? [],
      missingRules: (exp.expectedRules ?? []).filter((r) => !fired.has(r)),
      forbiddenFired: [...new Set(forbiddenFired)],
    };
  });

  return {
    id: meta.id,
    title: meta.title,
    split: meta.split,
    ambiguous: meta.ambiguous,
    reviewed: meta.reviewed,
    expected: meta.expected.move.classification,
    actual: evaluated.classification,
    plies,
    move: evaluated,
    ...(aiReport ? { ai: aiReport } : {}),
  };
}

export async function evaluateCorpus(
  casesDir: string,
  opts: { ai?: AiOptions } = {},
): Promise<{ results: CaseResult[]; metrics: CorpusMetrics; ai?: AiReport }> {
  const dirs = readdirSync(casesDir)
    .filter((d) => existsSync(join(casesDir, d, "case.json")))
    .sort();
  let results: CaseResult[];
  if (opts.ai && !opts.ai.dryRun) {
    // Con llamadas reales, de a una: un modelo local atiende de a una solicitud; corta si no responde.
    results = [];
    for (const d of dirs) {
      // codechess-ignore-next-line PERF-AWAIT-001: secuencial a propósito, una llamada al modelo por caso
      const r = await evaluateCase(join(casesDir, d), opts);
      results.push(r);
      if (r.ai?.error && FATAL_AI_ERRORS.has(r.ai.error.kind as never)) break;
    }
  } else {
    results = await Promise.all(dirs.map((d) => evaluateCase(join(casesDir, d), opts)));
  }
  const metrics = computeMetrics(results);
  if (!opts.ai) return { results, metrics };

  const moves = results.flatMap((r) => (r.ai ? [r.ai] : []));
  const usage = moves.reduce((u, m) => (m.usage ? addUsage(u, m.usage) : u), EMPTY_USAGE);
  return {
    results,
    metrics,
    ai: {
      model: opts.ai.provider.model,
      billing: opts.ai.provider.billing,
      dryRun: opts.ai.dryRun,
      moves,
      usage,
      estimatedInputTokens: moves.reduce((s, m) => s + m.estimate.inputTokens, 0),
    },
  };
}

export function computeMetrics(results: CaseResult[]): CorpusMetrics {
  const ratio = (): Ratio => ({ hit: 0, total: 0 });
  const m: CorpusMetrics = {
    cases: results.length,
    ruleRecall: ratio(),
    forbiddenViolations: 0,
    moveExact: ratio(),
    moveWithinOne: ratio(),
    plyExact: ratio(),
    plyWithinOne: ratio(),
    naturePrimary: ratio(),
    negativeAsPositive: 0,
    unmappedPlies: 0,
  };
  const NEG = new Set<Classification>(["mistake", "blunder"]);
  const POS = new Set<Classification>(["good", "excellent"]);

  for (const r of results) {
    // Reglas: se miden en todos los casos, incluso los ambiguos.
    for (const p of r.plies) {
      if (!p.found) m.unmappedPlies++;
      m.forbiddenViolations += p.forbiddenFired.length;
      m.ruleRecall.total += p.expectedRules.length;
      m.ruleRecall.hit += p.expectedRules.length - p.missingRules.length;
    }
    if (NEG.has(r.expected) && POS.has(r.actual)) m.negativeAsPositive++;
    if (r.ambiguous) continue;

    m.moveExact.total++;
    m.moveWithinOne.total++;
    if (r.actual === r.expected) m.moveExact.hit++;
    if (distance(r.expected, r.actual) <= 1) m.moveWithinOne.hit++;
    for (const p of r.plies) {
      m.plyExact.total++;
      m.plyWithinOne.total++;
      m.naturePrimary.total++;
      if (p.actual === p.expected) m.plyExact.hit++;
      if (distance(p.expected, p.actual) <= 1) m.plyWithinOne.hit++;
      if (p.actualNature === p.expectedNature) m.naturePrimary.hit++;
    }
  }
  return m;
}

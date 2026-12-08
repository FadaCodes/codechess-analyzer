/**
 * Orquestación: partida resuelta → jugadas → reglas → evaluación → Game.
 */
import {
  accuracy,
  classifyMove,
  classifyPly,
  keyMoments,
  moveNatures,
  plyNatures,
  type PolicyMode,
  type RuleRegistry,
  verdict,
} from "../core/evaluate.js";
import { type Game, GameSchema, type Move, type Ply } from "../core/schema.js";
import type { RawGame } from "../git/repo.js";
import { symbolNames } from "../plies/build-plies.js";
import { type CollectedMove, collectPlies, type SkippedFile } from "../plies/collect.js";
import { buildPlyView, type PlyView } from "../plies/views.js";
import { redactPlyView, secretLines } from "../rules/redact.js";
import { BUILTIN_RULES, CORR_FIX_RULE_ID } from "../rules/index.js";
import type { LintMessage, RuleDefinition } from "../rules/types.js";
import { isTestFile } from "../rules/util.js";
import { type AiMoveInput, buildMoveInput } from "../ai/context.js";
import { addUsage, EMPTY_USAGE, estimateTokens, type TokenUsage } from "../ai/tokens.js";
import { mergeAi, type MergeStats } from "../ai/merge.js";
import { SYSTEM_PROMPT } from "../ai/prompt.js";
import { type AiBilling, AiError, type AiProvider, FATAL_AI_ERRORS } from "../ai/provider.js";
import { parseSource } from "../plies/build-plies.js";
import { impactOf } from "./impact.js";
import { runRules } from "./engine.js";
import { EslintRunner, type IntegrationStatus } from "./eslint.js";
import { TypeProgramFactory } from "./types-program.js";

export interface AnalysisLimits {
  maxMovesPerGame: number;
  maxPliesPerMove: number;
  maxChangedLinesPerMove: number;
}

export const DEFAULT_LIMITS: AnalysisLimits = { maxMovesPerGame: 50, maxPliesPerMove: 40, maxChangedLinesPerMove: 1500 };

export interface AnalyzeOptions {
  mode: PolicyMode;
  /** Reglas ya filtradas y ajustadas por la configuración. */
  rules?: readonly RuleDefinition[];
  /** false si la configuración desactiva CORR-FIX-001. */
  corrFix?: boolean;
  limits?: Partial<AnalysisLimits>;
  /** Filtro de rutas (include/exclude de la configuración). */
  pathFilter?: (path: string) => boolean;
  /** false para no buscar ESLint (p. ej. en tests). */
  eslint?: boolean;
  /** Construir las vistas antes/después de cada jugada (para el reporte HTML). */
  withViews?: boolean;
  /** Evaluación con IA (ADR-008). */
  ai?: AiOptions;
}

export interface AiOptions {
  provider: AiProvider;
  /** Solo construir el contexto y estimar los tokens, sin llamar al modelo. */
  dryRun: boolean;
  maxInputTokens: number;
  /** Rutas que nunca se envían (ai.exclude + sensibles por defecto). */
  excluded: (path: string) => boolean;
}

export interface AiMoveReport {
  sha: string;
  input: AiMoveInput;
  estimate: { inputTokens: number };
  usage?: TokenUsage;
  stats?: MergeStats;
  error?: { kind: string; message: string };
}

export interface AiReport {
  model: string;
  billing: AiBilling;
  dryRun: boolean;
  moves: AiMoveReport[];
  usage: TokenUsage;
  /** Tokens de entrada estimados de todos los movimientos. */
  estimatedInputTokens: number;
}

export interface AnalysisResult {
  game: Game;
  skipped: Map<string, SkippedFile[]>;
  integrations: { typescript: IntegrationStatus; eslint: IntegrationStatus };
  /** Avisos para el usuario (límites alcanzados, integraciones con errores). */
  warnings: string[];
  /** Errores internos de reglas. */
  errors: string[];
  /** Vistas antes/después por id de jugada (solo con `withViews`). */
  views: Map<string, PlyView>;
  /** Resumen de la evaluación con IA (solo con `ai`). */
  ai?: AiReport;
}

/** Ejecuta la IA sobre un movimiento ya evaluado y fusiona el resultado. */
export async function evaluateMoveWithAi(collected: CollectedMove, move: Move, ai: AiOptions): Promise<{ move: Move; report: AiMoveReport }> {
  const systemTokens = estimateTokens(SYSTEM_PROMPT);
  const input = buildMoveInput(collected, move, {
    maxInputTokens: ai.maxInputTokens,
    excluded: ai.excluded,
    systemTokens,
  });
  const inputTokens = systemTokens + estimateTokens(JSON.stringify(input.plies)) + estimateTokens(input.message);
  const report: AiMoveReport = { sha: move.sha, input, estimate: { inputTokens } };
  if (ai.dryRun || input.plies.length === 0) return { move, report };

  const files = new Map(collected.files.map((f) => [f.filePath, f]));
  const views = new Map<string, ReturnType<typeof parseSource> | null>();
  const viewOf = (path: string) => {
    if (!views.has(path)) {
      const after = files.get(path)?.after ?? null;
      views.set(path, after === null ? null : parseSource(after, path));
    }
    return views.get(path)!;
  };

  const result = await ai.provider.evaluateMove(input);
  const merged = mergeAi(move, result.response, {
    impactOf: (ply) => {
      const sf = viewOf(ply.filePath);
      return impactOf(undefined, ply.filePath, ply, sf ? { text: sf.text, lines: sf.text.split("\n"), sf } : null);
    },
    isTest: isTestFile,
  });
  return {
    move: merged.move,
    report: { ...report, usage: result.usage, stats: merged.stats },
  };
}

/** Vistas de las jugadas conservadas de un movimiento ya evaluado. */
export function moveViews(collected: CollectedMove, move: Move): Map<string, PlyView> {
  const views = new Map<string, PlyView>();
  const files = new Map(collected.files.map((f) => [f.filePath, f]));
  for (const ply of move.plies) {
    const file = files.get(ply.filePath);
    // Los reportes contienen código del repo: sin secretos, igual que el prompt de la IA.
    if (file) views.set(ply.id, redactPlyView(buildPlyView(file, ply, ply.findings, ply.bestMove), secretLines(ply.findings)));
  }
  return views;
}

export interface MoveExtras {
  typeFactory?: TypeProgramFactory;
  lint?: ReadonlyMap<string, readonly LintMessage[]>;
}

export function ruleRegistry(rules: readonly RuleDefinition[] = BUILTIN_RULES): RuleRegistry {
  const map = new Map(rules.map((r) => [r.id, { blocking: r.blocking, ...(r.natures ? { natures: r.natures } : {}) }]));
  map.set(CORR_FIX_RULE_ID, { blocking: false, natures: ["corrective"] });
  return map;
}

/** Elige las jugadas de mayor riesgo cuando el movimiento supera los límites (ADR-001). */
function applyMoveLimits(plies: Ply[], limits: AnalysisLimits): { kept: Ply[]; partial: boolean } {
  const lines = (p: Ply) => p.addedLines.length + p.removedLines.length;
  const totalLines = plies.reduce((s, p) => s + lines(p), 0);
  if (plies.length <= limits.maxPliesPerMove && totalLines <= limits.maxChangedLinesPerMove) {
    return { kept: plies, partial: false };
  }
  const ranked = [...plies].sort((a, b) => b.loss - a.loss || b.findings.length - a.findings.length);
  const kept: Ply[] = [];
  let used = 0;
  for (const p of ranked) {
    if (kept.length >= limits.maxPliesPerMove) break;
    if (kept.length > 0 && used + lines(p) > limits.maxChangedLinesPerMove) continue;
    kept.push(p);
    used += lines(p);
  }
  return { kept, partial: true };
}

export function evaluateMove(
  move: CollectedMove,
  root: string,
  opts: AnalyzeOptions,
  extras: MoveExtras = {},
): { move: Move; errors: string[]; warnings: string[] } {
  const rules = opts.rules ?? BUILTIN_RULES;
  const registry = ruleRegistry(rules);
  const limits = { ...DEFAULT_LIMITS, ...opts.limits };
  const { byPly, errors, warnings, suppressed } = runRules(move, {
    root,
    rules,
    corrFix: opts.corrFix ?? true,
    ...(extras.typeFactory ? { typeFactory: extras.typeFactory } : {}),
    ...(extras.lint ? { lint: extras.lint } : {}),
  });

  const plies: Ply[] = [];
  for (const file of move.files) {
    const previous = file.before === null ? new Set<string>() : symbolNames(file.before, file.filePath);
    for (const raw of file.plies) {
      const findings = byPly.get(raw.id) ?? [];
      const { classification, loss } = classifyPly(findings);
      plies.push({
        ...raw,
        classification,
        loss,
        findings,
        natures: plyNatures(findings, registry, {
          commitMessage: move.message,
          isNewSymbol: !previous.has(raw.symbol),
          isTest: isTestFile(file.filePath),
        }),
      });
    }
  }

  const { kept, partial } = applyMoveLimits(plies, limits);
  return {
    move: {
      sha: move.sha,
      message: move.message,
      classification: classifyMove(kept),
      natures: moveNatures(kept),
      plies: kept,
      partial,
      suppressions: suppressed,
    },
    errors,
    warnings,
  };
}

export function buildGame(base: string, head: string, moves: Move[], opts: AnalyzeOptions): Game {
  const registry = ruleRegistry(opts.rules ?? BUILTIN_RULES);
  return GameSchema.parse({
    schemaVersion: 1,
    base,
    head,
    moves,
    accuracy: accuracy(moves.flatMap((m) => m.plies)),
    keyMoments: keyMoments(moves),
    verdict: verdict(moves, opts.mode, registry),
  });
}

/** Estado de la integración con TypeScript según cómo se resolvieron los archivos analizados. */
export function typescriptStatus(factory: TypeProgramFactory): IntegrationStatus {
  const u = factory.usage;
  if (u.available > 0) {
    const projects = [...u.projects];
    const detail = projects.length === 1 ? projects[0]! : `${projects.length} proyectos`;
    const partial = u.noDependencies + u.noConfig > 0 ? `; ${u.noDependencies + u.noConfig} archivo(s) sin compilar` : "";
    return { available: true, detail: `${detail}${partial}` };
  }
  if (u.noDependencies > 0) return { available: false, detail: "dependencias sin instalar (no hay node_modules)" };
  if (u.noConfig > 0) return { available: false, detail: "ningún tsconfig.json incluye los archivos cambiados" };
  return { available: false, detail: "sin archivos TypeScript cambiados" };
}

export async function analyzeGame(raw: RawGame, opts: AnalyzeOptions): Promise<AnalysisResult> {
  const limits = { ...DEFAULT_LIMITS, ...opts.limits };
  const warnings: string[] = [];
  const errors: string[] = [];

  let rawMoves = raw.moves;
  if (rawMoves.length > limits.maxMovesPerGame) {
    warnings.push(
      `La partida tiene ${rawMoves.length} movimientos; se analizan los ${limits.maxMovesPerGame} más recientes (limits.maxMovesPerGame).`,
    );
    rawMoves = rawMoves.slice(-limits.maxMovesPerGame);
  }

  const collected = await collectPlies({ ...raw, moves: rawMoves }, opts.pathFilter);
  const rules = opts.rules ?? BUILTIN_RULES;
  const ruleIds = new Set(rules.map((r) => r.id));

  const typeFactory = new TypeProgramFactory(raw.root);

  let eslint: IntegrationStatus = {
    available: false,
    detail: opts.eslint === false ? "desactivado con --no-eslint" : "desactivado en la configuración",
  };
  let runner: EslintRunner | null = null;
  if (ruleIds.has("LINT-001") && opts.eslint !== false) {
    ({ runner, status: eslint } = await EslintRunner.create(raw.root));
  }

  const skipped = new Map<string, SkippedFile[]>();
  const moves: Move[] = [];
  const views = new Map<string, PlyView>();
  const aiMoves: AiMoveReport[] = [];
  let aiDisabled = false;
  // Secuencial a propósito: la fábrica de tipos reutiliza el programa del movimiento anterior.
  for (const c of collected) {
    skipped.set(c.sha, c.skipped);
    let lint: Map<string, LintMessage[]> | undefined;
    if (runner) {
      const contents = new Map(c.files.filter((f) => f.after !== null).map((f) => [f.filePath, f.after!]));
      // codechess-ignore-next-line PERF-AWAIT-001: secuencial a propósito, ver el comentario del bucle
      const r = await runner.lint(contents);
      lint = r.messages;
      warnings.push(...r.errors);
    }
    const r = evaluateMove(c, raw.root, opts, { typeFactory, ...(lint ? { lint } : {}) });
    errors.push(...r.errors);
    warnings.push(...r.warnings);
    if (opts.ai && !aiDisabled) {
      try {
        // codechess-ignore-next-line PERF-AWAIT-001: secuencial a propósito, un modelo local atiende de a una solicitud
        const ai = await evaluateMoveWithAi(c, r.move, opts.ai);
        r.move = ai.move;
        aiMoves.push(ai.report);
      } catch (err) {
        if (!(err instanceof AiError)) throw err;
        aiMoves.push({
          sha: c.sha,
          input: { sha: c.sha, message: c.message, imports: [], plies: [], omitted: [], redactions: 0 },
          estimate: { inputTokens: 0 },
          error: { kind: err.kind, message: err.message },
        });
        warnings.push(`IA: ${err.message}`);
        // Sin conexión o sin el modelo, no tiene sentido seguir intentando.
        if (FATAL_AI_ERRORS.has(err.kind)) aiDisabled = true;
      }
    }
    moves.push(r.move);
    if (opts.withViews) for (const [id, v] of moveViews(c, r.move)) views.set(id, v);
  }

  const typescript = ruleIds.has("TS-DIAG-001")
    ? typescriptStatus(typeFactory)
    : { available: false, detail: "desactivado en la configuración" };

  let ai: AiReport | undefined;
  if (opts.ai) {
    const usage = aiMoves.reduce((u, m) => (m.usage ? addUsage(u, m.usage) : u), EMPTY_USAGE);
    ai = {
      model: opts.ai.provider.model,
      billing: opts.ai.provider.billing,
      dryRun: opts.ai.dryRun,
      moves: aiMoves,
      usage,
      estimatedInputTokens: aiMoves.reduce((sum, m) => sum + m.estimate.inputTokens, 0),
    };
  }

  return {
    game: buildGame(raw.base, raw.head, moves, opts),
    skipped,
    integrations: { typescript, eslint },
    warnings,
    errors,
    views,
    ...(ai ? { ai } : {}),
  };
}

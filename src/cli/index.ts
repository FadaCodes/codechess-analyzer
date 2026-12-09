#!/usr/bin/env node
import { createRequire } from "node:module";
import { Command, Option } from "commander";
import { z } from "zod";
import pc from "picocolors";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { execa } from "execa";
import { renderHtml } from "../report/html/render.js";
import { type AiReport, analyzeGame } from "../analysis/analyze.js";
import { applyRuleOverrides, type Config, ConfigError, configJsonSchema, loadConfig, pathFilter } from "../config/config.js";
import { diagnose, LOCAL_MODEL_TIERS } from "../ai/doctor.js";
import { buildRequestFile, ExchangeError, ExportOnlyProvider, ImportedProvider, parseResponseFile } from "../ai/exchange.js";
import { isLoopbackHost, makeAiOptions, resolveModel, resolveOllamaHost } from "../ai/factory.js";
import { renderUserPrompt } from "../ai/context.js";
import { SYSTEM_PROMPT } from "../ai/prompt.js";
import { AI_CATEGORIES } from "../ai/schema.js";
import { gameJsonSchema } from "../core/schema.js";
import type { PolicyMode } from "../core/evaluate.js";
import { evaluateCorpus, type Ratio } from "../eval/corpus.js";
import { extractCandidates } from "../eval/extract.js";
import { GitError, repoRoot, resolveGame } from "../git/repo.js";
import { AgentArgError, detectAgents } from "../skill/agents.js";
import { SKILL_NAME, SkillError, skillStatus } from "../skill/install.js";
import { registerSkillCommands, skillLocations } from "./skill-commands.js";
import { InitError, writeInitialConfig } from "./init.js";
import { createProgress } from "./progress.js";
import { resolveFormat, writesExtraHtml } from "./report-format.js";
import { OutputError, writeOutput } from "./output.js";
import { parseGameSpec, UsageError } from "./game-spec.js";
import type { RawPly } from "../plies/build-plies.js";
import { collectPlies, type CollectedMove, movePlies } from "../plies/collect.js";
import { renderPretty } from "../report/pretty.js";
import { terminalSafe as safe } from "../report/terminal.js";
import { ALL_RULE_IDS, BUILTIN_RULES, CORR_FIX_RULE_ID } from "../rules/index.js";
import { CLASSIFICATION_LABEL } from "../report/labels.js";
import { PACKAGE_NAME } from "../package-info.js";

// Windows busca los ejecutables primero en la carpeta actual: un `git.exe` dentro de un repo
// ajeno se ejecutaría en lugar del git real. Esta variable hace que solo se busque en PATH.
if (process.platform === "win32") process.env.NoDefaultCurrentDirectoryInExePath = "1";

const require = createRequire(import.meta.url);
const { version } = require("../package.json") as { version: string };

const targetArg = "commit (<rev>) o rango (<base>..<head>); por defecto, los cambios en stage";
const formatOption = (formats: string[] = ["pretty", "json"]) =>
  new Option("--format <format>", "formato de salida (por defecto: configuración o pretty)").choices(formats);

// ---------------------------------------------------------------------------
// review
// ---------------------------------------------------------------------------

interface ReviewOptions {
  staged: boolean;
  format?: "pretty" | "json" | "html";
  mode?: PolicyMode;
  verbose: boolean;
  eslint: boolean;
  out?: string;
  open: boolean;
  ai: boolean;
  dryRun: boolean;
  showPrompt: boolean;
  aiExport?: string;
  aiImport?: string;
}

const AI_CATEGORY_TITLE: Record<(typeof AI_CATEGORIES)[number], string> = {
  correctness: "IA · correctitud",
  security: "IA · seguridad",
  robustness: "IA · robustez",
  performance: "IA · rendimiento",
  maintainability: "IA · mantenibilidad",
  testing: "IA · testing",
  compatibility: "IA · compatibilidad",
};

const OMIT_REASON = { trivial: "trivial", excluded: "excluida", budget: "sin presupuesto" } as const;

/** Resumen de la IA: estimación de tokens en --dry-run, uso real si se evaluó. Va a stderr. */
function printAiReport(ai: AiReport, showPrompt: boolean): void {
  const out = (s: string) => console.error(s);
  out("");
  const local = ai.billing === "local";
  const agent = ai.billing === "agent";
  const title = ai.dryRun
    ? `♟ IA · simulación (--dry-run): no se envió nada${local ? ` · modelo local ${safe(ai.model)}` : ""}`
    : agent
      ? `♟ IA · respuesta importada de ${safe(ai.model)}`
      : `♟ IA · ${safe(ai.model)}${local ? " (local, Ollama)" : ""}`;
  out(pc.bold(title));
  if (showPrompt) {
    out(pc.dim("──── prompt del sistema ────"));
    out(SYSTEM_PROMPT);
  }
  for (const m of ai.moves) {
    const head = `${m.sha === "STAGED" ? "staged" : m.sha.slice(0, 7)}: ${m.input.plies.length} jugada(s) a enviar`;
    const omitted = m.input.omitted.length
      ? `, ${m.input.omitted.length} omitida(s) (${[...new Set(m.input.omitted.map((o) => OMIT_REASON[o.reason]))].join(", ")})`
      : "";
    const red = m.input.redactions ? pc.yellow(`, ${m.input.redactions} secreto(s) redactado(s)`) : "";
    if (m.error) {
      out(`  ${m.sha === "STAGED" ? "staged" : m.sha.slice(0, 7)} → ${pc.red(safe(m.error.message))}`);
      continue;
    }
    const usage = agent
      ? "evaluado por tu agente"
      : m.usage
        ? `${m.usage.input} tokens de entrada, ${m.usage.output} de salida · sin costo (local)`
        : `~${m.estimate.inputTokens} tokens de entrada`;
    const mismatch = m.stats?.unknownPlies ? pc.yellow(` · ${m.stats.unknownPlies} jugada(s) de la respuesta no coinciden con el código actual`) : "";
    const retried = m.retries ? pc.dim(` · ${m.retries} petición(es) de reintento`) : "";
    out(`  ${head}${omitted}${red} · ${usage}${mismatch}${retried}`);
    if (m.failedPlies?.length) {
      const reasons = [...new Set(m.failedPlies.map((f) => safe(f.reason)))].join(" / ");
      out(pc.yellow(`    ${m.failedPlies.length} jugada(s) sin evaluación de IA tras reintentar: ${reasons}`));
    }
    if (showPrompt && m.input.plies.length > 0) {
      out(pc.dim(`──── mensaje para ${m.sha.slice(0, 7)} ────`));
      out(safe(renderUserPrompt(m.input)));
    }
  }
  const remoteHost = process.env.OLLAMA_HOST?.trim();
  if (local && remoteHost && !isLoopbackHost(remoteHost)) out(`  Costo: ninguno. El modelo corre en ${remoteHost} (OLLAMA_HOST).`);
  else if (local) out("  Costo: ninguno. El modelo corre en tu equipo y el código no sale de él.");
  else out(`  Costo de API para CodeChess: ninguno. La evaluación la hizo ${safe(ai.model)}.`);
  if (ai.dryRun) out(`  Total estimado: ~${ai.estimatedInputTokens} tokens de entrada.`);
}

/** Lee un JSON indicado por el usuario; los errores se explican sin traza. */
/** Tope para `--ai-import`: una respuesta legítima ocupa unos pocos KB por jugada. */
const MAX_IMPORT_BYTES = 10 * 1024 * 1024;

function readJsonFile(path: string): unknown {
  let text: string;
  try {
    if (statSync(resolve(path)).size > MAX_IMPORT_BYTES) {
      throw new ExchangeError(`${path} pesa más de ${MAX_IMPORT_BYTES / 1024 / 1024} MB: no parece una respuesta de CodeChess.`);
    }
    text = readFileSync(resolve(path), "utf8");
  } catch (err) {
    if (err instanceof ExchangeError) throw err;
    const code = (err as NodeJS.ErrnoException).code;
    throw new ExchangeError(code === "ENOENT" ? `No existe el archivo ${path}.` : `No se pudo leer ${path}: ${(err as Error).message}`);
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new ExchangeError(`${path} no es JSON válido: ${(err as Error).message}`);
  }
}

/** Avisa, antes de enviar nada, si el código saldrá del equipo. */
function warnAiDestination(config: Config): void {
  const host = resolveOllamaHost(config);
  if (!isLoopbackHost(host)) console.error(pc.yellow(`aviso: el código se enviará a Ollama en ${safe(host)}, fuera de este equipo (OLLAMA_HOST).`));
}

/** Abre un archivo con la aplicación por defecto del sistema. */
async function openFile(path: string): Promise<void> {
  const [cmd, args] =
    process.platform === "darwin"
      ? ["open", [path]]
      : process.platform === "win32"
        ? ["explorer.exe", [path]] // sin cmd.exe: la ruta no pasa por su intérprete (& | ^)
        : ["xdg-open", [path]];
  const r = await execa(cmd, args, { reject: false, detached: true, stdio: "ignore" });
  // explorer.exe termina con código 1 aunque abra el archivo: ahí solo cuenta no haber podido lanzarlo.
  const failed = process.platform === "win32" ? r.exitCode === undefined : r.failed;
  if (failed) console.error(pc.yellow(`No se pudo abrir el navegador; abre el archivo manualmente: ${path}`));
}

function defaultReportPath(root: string, head: string): string {
  const name = head === "STAGED" ? "staged" : head.slice(0, 7);
  return join(root, ".codechess", "reports", `review-${name}.html`);
}

async function review(target: string | undefined, opts: ReviewOptions): Promise<void> {
  const progress = createProgress();
  try {
    await reviewWithProgress(target, opts, progress);
  } finally {
    progress.stop();
  }
}

async function reviewWithProgress(target: string | undefined, opts: ReviewOptions, progress: ReturnType<typeof createProgress>): Promise<void> {
  // El spinner empieza con el análisis (evento "prepare"): los avisos de configuración y de
  // destino de la IA ya se imprimieron y no se mezclan con él.
  const raw = await resolveGame(process.cwd(), parseGameSpec(target, opts.staged));
  const { config, path: configPath, warnings: configWarnings } = loadConfig(raw.root, ALL_RULE_IDS);
  for (const w of configWarnings) console.error(pc.yellow(`aviso: ${safe(w)}`));
  const mode = opts.mode ?? config.mode;
  const format = resolveFormat({ ...(opts.format ? { format: opts.format } : {}), open: opts.open, configFormat: config.report.format });
  const rules = applyRuleOverrides(BUILTIN_RULES, config.rules);
  if (opts.aiExport && opts.aiImport) throw new ExchangeError("Usa --ai-export o --ai-import, no los dos a la vez.");
  // --ai-export: prepara la solicitud para el agente del usuario (sin red). --ai-import: aplica su respuesta.
  const imported = opts.aiImport ? parseResponseFile(readJsonFile(opts.aiImport)) : null;
  // `ai.enabled` del repositorio no basta para enviar código: el archivo viaja con el repo y
  // lo puede escribir cualquiera. Lo activa quien ejecuta: --ai o CODECHESS_AI=1 (CI, hooks).
  const aiFromEnv = process.env.CODECHESS_AI === "1";
  if (config.ai.enabled && !opts.ai && !aiFromEnv && !opts.dryRun && !opts.aiExport && !imported) {
    console.error(pc.yellow("aviso: ai.enabled en codechess.config.json no envía código por sí solo; usa --ai o CODECHESS_AI=1."));
  }
  const aiRequested = opts.ai || opts.dryRun || aiFromEnv || Boolean(opts.aiExport) || imported !== null;
  // Con una evaluación real de IA y salida en la terminal, también se guarda el HTML.
  const extraHtml = writesExtraHtml(format, {
    ai: opts.ai || aiFromEnv,
    dryRun: opts.dryRun,
    aiExport: Boolean(opts.aiExport),
    aiImport: imported !== null,
  });
  if (aiRequested && !opts.aiExport && !imported) warnAiDestination(config);
  const ai = !aiRequested
    ? undefined
    : opts.aiExport
      ? makeAiOptions(config, { dryRun: true, provider: new ExportOnlyProvider() })
      : imported
        ? makeAiOptions(config, { dryRun: false, provider: new ImportedProvider(imported) })
        : makeAiOptions(config, { dryRun: opts.dryRun });

  if (raw.moves.every((m) => m.files.length === 0)) {
    progress.stop();
    const hint =
      raw.head === "STAGED"
        ? "No hay cambios en stage. Prueba `git add <archivos>`, `npx @fadacode/codechess-analyzer review HEAD` o `npx @fadacode/codechess-analyzer review main..HEAD`."
        : "La partida no tiene cambios.";
    console.error(pc.yellow(hint));
    return;
  }

  const { game, errors, warnings, integrations, views, ai: aiReport } = await analyzeGame(raw, {
    mode,
    rules,
    corrFix: config.rules[CORR_FIX_RULE_ID] !== "off",
    limits: config.limits,
    pathFilter: pathFilter(config),
    eslint: opts.eslint,
    withViews: format === "html" || extraHtml,
    ...(ai ? { ai } : {}),
    onProgress: progress.handle,
  });
  progress.stop();
  for (const w of warnings) console.error(pc.yellow(`aviso: ${safe(w)}`));
  for (const e of errors) console.error(pc.dim(`aviso interno: ${safe(e)}`));

  if (opts.aiExport && aiReport) {
    const out = resolve(opts.aiExport);
    const request = buildRequestFile(game.base, game.head, aiReport.moves);
    writeOutput(raw.root, out, `${JSON.stringify(request, null, 2)}\n`);
    const plies = request.moves.reduce((n, m) => n + m.plyIds.length, 0);
    console.log(`♟ Solicitud de IA escrita en ${pc.bold(relative(process.cwd(), out) || out)}: ${request.moves.length} movimiento(s), ${plies} jugada(s).`);
    console.log(pc.dim(`  No se envió nada. Pídele a tu agente que la evalúe (skill ${SKILL_NAME}) y luego usa --ai-import.`));
    return;
  }

  const ruleTitles = new Map(BUILTIN_RULES.map((r) => [r.id, r.title]));
  ruleTitles.set(CORR_FIX_RULE_ID, "Corrige un problema previo");
  for (const [cat, title] of Object.entries(AI_CATEGORY_TITLE)) ruleTitles.set(`AI-${cat.toUpperCase()}`, title);

  const writeHtmlReport = (): string => {
    const out = resolve(opts.out ?? defaultReportPath(raw.root, raw.head));
    writeOutput(raw.root, out, renderHtml({ game, views, mode, version, generatedAt: new Date(), ruleTitles, integrations }));
    return out;
  };
  const shown = (path: string): string => {
    const rel = relative(process.cwd(), path);
    return rel && !rel.startsWith("..") ? rel : path;
  };

  if (format === "json") {
    console.log(JSON.stringify(game, null, 2));
  } else if (format === "html") {
    const out = writeHtmlReport();
    console.log(`♟ Reporte generado: ${pc.bold(shown(out))}`);
    console.log(pc.dim("  Contiene código de tu repositorio: compártelo con criterio."));
    if (opts.open) await openFile(out);
  } else {
    console.log(renderPretty(game, { mode, verbose: opts.verbose, ruleTitles, integrations }));
    if (configPath === null) {
      console.log(
        pc.dim(`Sin codechess.config.json: se usan los valores por defecto. Para crearlo con todas las opciones: npx ${PACKAGE_NAME} init`),
      );
    }
  }
  if (aiReport) printAiReport(aiReport, opts.showPrompt);
  // Solo si la IA evaluó algo: si Ollama no respondió, el HTML no aportaría nada nuevo.
  if (extraHtml && aiReport?.moves.some((m) => m.stats !== undefined)) {
    const out = writeHtmlReport();
    console.log(`\n♟ Reporte HTML (con la evaluación de IA): ${pc.bold(shown(out))}`);
    if (opts.open) await openFile(out);
    else console.log(pc.dim("  Ábrelo en el navegador, o agrega --open la próxima vez. Contiene código de tu repositorio."));
  }
  // Si se pidió la IA explícitamente (--ai) y Ollama no responde, tarda demasiado o falta el modelo, se informa con código 2.
  if (opts.ai && !opts.dryRun && aiReport?.moves.some((m) => m.error?.kind === "network" || m.error?.kind === "timeout" || m.error?.kind === "not-found")) {
    process.exitCode = 2;
  }
  if (game.verdict === "block") process.exitCode = 1;
}

// ---------------------------------------------------------------------------
// plies (diagnóstico)
// ---------------------------------------------------------------------------

const KIND_LABEL: Record<RawPly["symbolKind"], string> = {
  function: "función",
  method: "método",
  class: "clase",
  property: "propiedad",
  interface: "interfaz",
  type: "tipo",
  enum: "enum",
  variable: "variable",
  statement: "sentencia",
  hunk: "bloque",
  "file-deleted": "archivo eliminado",
};

const SKIP_LABEL = {
  "not-analyzable": "no es TS/JS",
  binary: "binario",
  "rename-only": "solo renombrado",
  excluded: "excluido por la configuración",
} as const;

function printPlies(moves: CollectedMove[]): void {
  console.log(pc.bold("♟ CodeChess · jugadas") + pc.dim("  (diagnóstico: sin evaluar)"));
  let total = 0;
  for (const move of moves) {
    const title = move.sha === "STAGED" ? "cambios en stage" : move.sha.slice(0, 7);
    console.log(`\n${pc.cyan("Movimiento")} ${pc.bold(title)}  ${pc.dim(safe(move.message.split("\n")[0] ?? ""))}`);
    const plies = movePlies(move);
    if (plies.length === 0) console.log(pc.dim("  (sin jugadas TS/JS)"));
    for (const [file, list] of Map.groupBy(plies, (p) => p.filePath)) {
      console.log(`  ${safe(file)}`);
      const width = Math.max(...list.map((p) => p.symbol.length));
      for (const p of list) {
        const lines = `L${p.range.startLine}-${p.range.endLine}`;
        const delta = `${pc.green(`+${p.addedLines.length}`)} ${pc.red(`−${p.removedLines.length}`)}`;
        console.log(`    ${safe(p.symbol).padEnd(width)}  ${KIND_LABEL[p.symbolKind].padEnd(17)} ${lines.padEnd(10)} ${delta}`);
      }
    }
    total += plies.length;
    if (move.skipped.length > 0) {
      console.log(pc.dim(`  omitidos: ${move.skipped.map((s) => `${safe(s.path)} (${SKIP_LABEL[s.reason]})`).join(", ")}`));
    }
  }
  console.log(`\n${pc.bold("Total:")} ${moves.length} movimiento(s) · ${total} jugada(s)`);
}

// ---------------------------------------------------------------------------
// eval-corpus (desarrollo)
// ---------------------------------------------------------------------------

function pct(r: Ratio): string {
  return r.total === 0 ? "—" : `${r.hit}/${r.total} (${Math.round((100 * r.hit) / r.total)} %)`;
}

async function evalCorpus(dir: string, opts: { strict: boolean; ai: boolean; dryRun: boolean }): Promise<void> {
  const root = resolve(dir);
  const { config } = loadConfig(process.cwd(), ALL_RULE_IDS);
  const ai = opts.ai || opts.dryRun ? makeAiOptions(config, { dryRun: opts.dryRun }) : undefined;
  const { results, metrics, ai: aiReport } = await evaluateCorpus(root, ai ? { ai } : {});
  const label = (c: string | null) => (c === null ? pc.red("no encontrada") : CLASSIFICATION_LABEL[c as "good"].text);

  const modeNote = ai && !ai.dryRun ? `  (reglas + IA: ${ai.provider.model})` : "  (solo reglas deterministas, sin IA)";
  console.log(pc.bold("♟ CodeChess · evaluación del corpus") + pc.dim(`${modeNote}\n`));
  console.log(pc.dim("Caso   Esperado      Obtenido      Reglas"));
  for (const r of results) {
    const ok = r.actual === r.expected ? pc.green("=") : pc.yellow("≠");
    const missing = r.plies.flatMap((p) => p.missingRules);
    const forbidden = r.plies.flatMap((p) => p.forbiddenFired);
    const rules =
      missing.length === 0 && forbidden.length === 0
        ? pc.green("ok")
        : pc.red([...missing.map((m) => `falta ${m}`), ...forbidden.map((f) => `prohibida ${f}`)].join(", "));
    const flags = `${r.ambiguous ? " (ambiguo)" : ""}${r.reviewed ? "" : pc.dim(" [sin revisar]")}`;
    console.log(`${r.id}   ${label(r.expected).padEnd(13)} ${ok} ${label(r.actual).padEnd(11)} ${rules}${flags}`);
  }

  console.log(`\n${pc.bold("Métricas")} (${metrics.cases} casos)`);
  console.log(`  Recall de reglas esperadas ........ ${pct(metrics.ruleRecall)}`);
  console.log(`  Reglas prohibidas disparadas ...... ${metrics.forbiddenViolations}`);
  console.log(`  Jugadas etiquetadas no encontradas  ${metrics.unmappedPlies}`);
  console.log(`  Clasificación exacta (movimiento) . ${pct(metrics.moveExact)}`);
  console.log(`  Clasificación a ±1 (movimiento) ... ${pct(metrics.moveWithinOne)}`);
  console.log(`  Clasificación exacta (jugada) ..... ${pct(metrics.plyExact)}`);
  console.log(`  Clasificación a ±1 (jugada) ....... ${pct(metrics.plyWithinOne)}`);
  console.log(`  Naturaleza principal (jugada) ..... ${pct(metrics.naturePrimary)}`);
  console.log(`  Q6 · negativo calificado positivo . ${metrics.negativeAsPositive}`);

  if (aiReport) printAiReport(aiReport, false);

  const failed =
    metrics.ruleRecall.hit < metrics.ruleRecall.total ||
    metrics.forbiddenViolations > 0 ||
    metrics.unmappedPlies > 0 ||
    metrics.negativeAsPositive > 0;
  if (opts.strict && failed) process.exitCode = 1;
}

// ---------------------------------------------------------------------------

// Los errores de validación (configuración, respuesta de IA) se muestran en español.
z.config(z.locales.es());

const program = new Command()
  .name("codechess-analyzer")
  .description("Evalúa tus commits como partidas de ajedrez.")
  .version(version, "-V, --version", "muestra la versión")
  .helpOption("-h, --help", "muestra la ayuda")
  .helpCommand("help [comando]", "muestra la ayuda de un comando");

program
  .command("review")
  .description("Revisa una partida: clasifica cada movimiento y jugada, y señala los momentos clave.")
  .argument("[target]", targetArg)
  .option("--staged", "analizar los cambios en stage (es lo predeterminado)", false)
  .addOption(formatOption(["pretty", "json", "html"]))
  .option("--out <archivo>", "ruta del reporte HTML (por defecto .codechess/reports/review-<commit>.html)")
  .option("--open", "abrir el reporte HTML en el navegador (sin --format, implica html)", false)
  .addOption(
    new Option("--mode <mode>", "política: advisory (nunca bloquea) o balanced (bloquea graves errores confirmados)")
      .choices(["advisory", "balanced"]),
  )
  .option("-v, --verbose", "mostrar también las jugadas neutras y la evidencia de las positivas", false)
  .option("--no-eslint", "no ejecutar el ESLint del proyecto")
  .option("--ai", "evaluar también con IA usando un modelo local de Ollama (ver ai doctor); guarda además el reporte HTML", false)
  .option("--dry-run", "con IA: mostrar qué se enviaría y cuántos tokens ocupa, sin enviar nada", false)
  .option("--show-prompt", "con IA: imprimir el prompt completo", false)
  .option("--ai-export <archivo>", "preparar la solicitud de IA para tu agente de código (no envía nada)")
  .option("--ai-import <archivo>", "aplicar la respuesta de IA escrita por tu agente de código")
  .action(review);

program
  .command("init")
  .description("Crea codechess.config.json en la raíz del repositorio con todas las opciones y sus valores por defecto.")
  .option("--force", "reemplazar el archivo si ya existe", false)
  .action(async (opts: { force: boolean }) => {
    const root = await repoRoot(process.cwd());
    const { path, replaced } = writeInitialConfig(root, { force: opts.force, version });
    const shown = relative(process.cwd(), path);
    console.log(`♟ ${replaced ? "Reemplazado" : "Creado"} ${pc.bold(shown && !shown.startsWith("..") ? shown : path)} con la configuración por defecto.`);
    console.log("  Ajusta lo que necesites; lo que dejes igual se comporta como sin el archivo.");
    console.log(`  Cada opción se explica en tu editor al pasar el cursor (gracias a ${pc.cyan("$schema")}) y en el README:`);
    console.log(pc.dim(`  https://github.com/FadaCodes/codechess-analyzer#configuraci%C3%B3n-opcional`));
    console.log(
      `  Para IA con Ollama puedes añadir ${pc.cyan('"model"')} dentro de ${pc.cyan('"ai"')} (por defecto, el recomendado por ${pc.cyan(`npx ${PACKAGE_NAME} ai doctor`)}).`,
    );
    console.log(pc.dim("  Inclúyelo en git para que tu equipo y la CI usen la misma configuración."));
  });

program
  .command("plies", { hidden: true })
  .description("Muestra cómo se divide una partida en movimientos y jugadas (diagnóstico, sin evaluar).")
  .argument("[target]", targetArg)
  .option("--staged", "analizar los cambios en stage (es lo predeterminado)", false)
  .addOption(formatOption())
  .action(async (target: string | undefined, opts: { staged: boolean; format?: "pretty" | "json" }) => {
    const game = await resolveGame(process.cwd(), parseGameSpec(target, opts.staged));
    const { config } = loadConfig(game.root, ALL_RULE_IDS);
    const moves = await collectPlies(game, pathFilter(config));
    if ((opts.format ?? config.report.format) === "json") {
      const slim = moves.map((m) => ({ sha: m.sha, message: m.message, plies: movePlies(m), skipped: m.skipped }));
      console.log(JSON.stringify({ base: game.base, head: game.head, moves: slim }, null, 2));
    } else {
      printPlies(moves);
    }
  });

program
  .command("eval-corpus", { hidden: true })
  .description("Evalúa las reglas contra el corpus etiquetado (desarrollo).")
  .argument("[dir]", "carpeta de casos", "corpus/cases")
  .option("--strict", "salir con código 1 si falla recall, reglas prohibidas o Q6", false)
  .option("--ai", "evaluar también con IA usando un modelo local de Ollama", false)
  .option("--dry-run", "con IA: estimar los tokens de evaluar el corpus, sin enviar nada", false)
  .action(evalCorpus);

program
  .command("schema", { hidden: true })
  .description("Imprime (o escribe) el JSON Schema de la configuración o de la salida JSON.")
  .argument("<which>", "config | game")
  .option("-o, --out <file>", "escribir en un archivo en lugar de la salida estándar")
  .action((which: string, opts: { out?: string }) => {
    const schema = which === "config" ? configJsonSchema() : which === "game" ? gameJsonSchema() : null;
    if (schema === null) throw new UsageError(`Schema desconocido: ${which} (usa config o game)`);
    const text = `${JSON.stringify(schema, null, 2)}\n`;
    if (opts.out) writeFileSync(opts.out, text);
    else process.stdout.write(text);
  });

program
  .command("corpus-extract", { hidden: true })
  .description("Extrae casos candidatos para el corpus desde la historia del repositorio actual (desarrollo).")
  .argument("<range>", "rango de commits <base>..<head>")
  .requiredOption("--repo-url <url>", "URL pública del repositorio (se registra como fuente)")
  .requiredOption("--license <spdx>", "licencia del repositorio (p. ej. MIT); debe permitir redistribuir el código")
  .option("--out <dir>", "carpeta de candidatos", "corpus/candidates")
  .option("--max <n>", "cantidad máxima de candidatos", "30")
  .option("--start-id <n>", "primer número de caso (por defecto, el siguiente libre)")
  .action(async (range: string, opts: { repoUrl: string; license: string; out: string; max: string; startId?: string }) => {
    const spec = parseGameSpec(range, false);
    if (spec.kind !== "range") throw new UsageError("Indica un rango <base>..<head>");
    const out = resolve(opts.out);
    const startId = opts.startId ? Number(opts.startId) : nextCaseId([out, join(out, "..", "cases")]);
    const { written, analyzed } = await extractCandidates(process.cwd(), spec, Number(opts.max), {
      repoUrl: opts.repoUrl,
      license: opts.license,
      startId,
      outDir: out,
    });
    const shown = relative(process.cwd(), out);
    console.log(`Analizados ${analyzed} commits; ${written.length} candidato(s) escritos en ${shown && !shown.startsWith("..") ? shown : out}:`);
    for (const w of written) console.log(`  ${w.split("/").at(-1)}`);
    console.log(pc.dim("Etiquétalos (sin mirar prediction.json) y muévelos a corpus/cases/."));
  });

/** Siguiente número de caso libre mirando las carpetas Cnnn-* existentes. */
function nextCaseId(dirs: string[]): number {
  let max = 0;
  for (const d of dirs) {
    if (!existsSync(d)) continue;
    for (const name of readdirSync(d)) {
      const m = /^C(\d{3})/.exec(name);
      if (m) max = Math.max(max, Number(m[1]));
    }
  }
  return max + 1;
}

const aiCommand = program.command("ai").description("Opciones de IA: tu agente de código o un modelo local.");

aiCommand
  .command("doctor")
  .description("Revisa qué opciones de IA tiene este equipo y recomienda un modelo local según la memoria.")
  .action(async () => {
    const { config } = loadConfig(process.cwd(), ALL_RULE_IDS);
    const d = await diagnose({ ollamaHost: resolveOllamaHost(config) });
    const ok = (b: boolean) => (b ? pc.green("✓") : pc.dim("✗"));
    console.log(pc.bold("♟ CodeChess · opciones de IA en este equipo\n"));
    console.log(`Memoria: ${d.memoryGb} GB · Modelo local configurado: ${safe(resolveModel(config, d.memoryGb))}\n`);

    const loc = await skillLocations();
    const status = skillStatus(loc);
    const installed = status.filter((s) => s.state === "installed");
    const outdated = status.filter((s) => s.state === "outdated");
    const detected = detectAgents("project", loc);
    const detectedGlobal = detectAgents("global", loc);
    console.log(
      `${pc.bold("1. Tu agente de código (Claude Code, Codex, Kiro, Copilot…) — sin API key")}  ${ok(installed.length > 0)}`,
    );
    console.log("   Tu agente hace la evaluación con IA; CodeChess no llama a ningún modelo.");
    const names = [...new Set([...detected.native.map((n) => n.agent.label), ...detected.adapt.map((a) => a.label)])];
    console.log(pc.dim(`   Agentes detectados en este proyecto: ${names.join(", ") || "ninguno"}`));
    for (const s of [...installed, ...outdated]) {
      const where = s.scope === "project" ? "en este proyecto" : "para todos tus repos";
      console.log(`   ${s.state === "installed" ? pc.green("✓") : pc.yellow("!")} Skill ${where} para ${s.agent.label}${s.state === "outdated" ? pc.yellow(" (versión distinta)") : ""}`);
    }
    console.log("   Pasos:");
    let step = 0;
    const next = () => String.fromCharCode(97 + step++);
    if (installed.length === 0) {
      console.log(
        `   ${next()}. ${outdated.length ? "Actualiza" : "Instala"} la skill (detecta tus agentes y pregunta antes de instalar): ${pc.cyan(`npx @fadacode/codechess-analyzer skill install${outdated.length ? " --force" : ""}`)}`,
      );
    }
    console.log(`   ${next()}. Elige qué revisar: pon cambios en stage (${pc.cyan("git add <archivos>")}) o usa un commit o rango.`);
    console.log(`   ${next()}. En el chat de tu agente, dentro del repo, pídele «revisa mis cambios con CodeChess» o invoca la skill:`);
    console.log(`        ${pc.cyan(`/${SKILL_NAME}`)}              cambios en stage (si no hay, HEAD) — Claude Code, Kiro`);
    console.log(`        ${pc.cyan(`/${SKILL_NAME} HEAD~3..HEAD`)} un rango de commits`);
    console.log(`   ${next()}. Tu agente pedirá permiso para ejecutar codechess: aprueba solo esos comandos. Al terminar abre el reporte HTML.`);
    const usesClaude = [...detected.native, ...detectedGlobal.native].some((n) => n.agent.id === "claude");
    if (d.anthropicCredentials && usesClaude) {
      console.log(pc.yellow("   Ojo: hay ANTHROPIC_API_KEY en el entorno; Claude Code la usaría y cobraría el uso por API."));
    }
    console.log("");

    console.log(`${pc.bold("2. Modelo local con Ollama — gratis, el código no sale de tu equipo")}  ${ok(d.ollama.reachable)}`);
    if (!d.recommendation) {
      console.log(pc.yellow(`   Con ${d.memoryGb} GB de memoria no se recomienda un modelo local: usa la opción 1.`));
    } else {
      const r = d.recommendation;
      console.log(`   Recomendado para ${d.memoryGb} GB: ${pc.bold(r.model)} (~${r.sizeGb} GB) — ${r.note}`);
      if (!d.ollama.reachable) {
        console.log(`   Ollama no responde en ${safe(d.ollama.host)}. Instálalo desde https://ollama.com y ábrelo.`);
      } else {
        console.log(`   Ollama ${safe(d.ollama.version ?? "")} en ${safe(d.ollama.host)}; modelos: ${safe(d.ollama.models.join(", ")) || "ninguno"}`);
      }
      const has = d.ollama.models.some((m) => m === r.model || m === `${r.model}:latest`);
      if (!has) console.log(`   Descarga el modelo: ${pc.cyan(`ollama pull ${r.model}`)}`);
      console.log(`   Úsalo con ${pc.cyan("npx @fadacode/codechess-analyzer review --ai")} (o fija otro modelo con ${pc.cyan('"ai": { "model": "…" }')} en codechess.config.json; créalo con ${pc.cyan(`npx ${PACKAGE_NAME} init`)}).`);
    }
    console.log(pc.dim("   Referencia por memoria: " + LOCAL_MODEL_TIERS.slice().reverse().map((t) => `${t.minGb}+ GB → ${t.model}`).join(" · ")));
  });

registerSkillCommands(program);

program.parseAsync().catch((err: unknown) => {
  if (
    err instanceof ExchangeError ||
    err instanceof SyntaxError ||
    err instanceof AgentArgError ||
    err instanceof SkillError ||
    err instanceof UsageError ||
    err instanceof OutputError ||
    err instanceof InitError
  ) {
    console.error(pc.red(safe(err.message)));
    process.exitCode = 2;
    return;
  }
  if (err instanceof GitError || err instanceof ConfigError) {
    console.error(pc.red(safe(err instanceof GitError ? `Error de git: ${err.message}` : err.message)));
    process.exitCode = 2;
    return;
  }
  throw err;
});

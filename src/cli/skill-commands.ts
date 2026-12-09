/**
 * `codechess-analyzer skill install|uninstall` (ADR-010): detecta los agentes de código del
 * usuario, muestra qué va a hacer y pregunta antes de tocar nada. Nunca decide sola:
 * sin terminal interactiva exige `--agent` y/o `--yes`.
 */
import type { Command } from "commander";
import pc from "picocolors";
import { relative } from "node:path";
import { repoRoot } from "../git/repo.js";
import {
  AGENT_CHOICES,
  type AgentId,
  adaptPrompt,
  AGENTS,
  agentInfo,
  detectAgents,
  type Detection,
  NEUTRAL_AGENT,
  parseAgentArgs,
} from "../skill/agents.js";
import {
  installSkill,
  planInstall,
  SKILL_NAME,
  type SkillLocations,
  type SkillScope,
  skillStatus,
  supportsScope,
  uninstallSkill,
} from "../skill/install.js";
import { choose, confirm, isInteractive } from "./ask.js";

/** Carpeta personal y raíz del repo actual (o la carpeta actual si no es un repo git). */
export async function skillLocations(): Promise<SkillLocations> {
  let projectRoot = process.cwd();
  try {
    projectRoot = await repoRoot(process.cwd());
  } catch {
    /* fuera de un repo git: se usa la carpeta actual */
  }
  return { projectRoot };
}

/** Nombre para sugerir en `--agent` (el que usa la gente, no el id interno). */
const AGENT_CLI_NAME: Record<AgentId, string> = { claude: "claude", agents: "codex", kiro: "kiro", copilot: "copilot" };

const scopeLabel = (scope: SkillScope) => (scope === "global" ? "para todos tus repos" : "en este proyecto");
const whereLabel = (scope: SkillScope) => (scope === "global" ? "en tu carpeta personal" : "en este proyecto");

/** Ruta legible: relativa a la carpeta actual si queda dentro; si no, absoluta. */
function shown(path: string): string {
  const rel = relative(process.cwd(), path);
  return rel && !rel.startsWith("..") ? rel : path;
}

function installCmd(scope: SkillScope, extra = ""): string {
  return `npx @fadacode/codechess-analyzer skill install${scope === "global" ? " --global" : ""}${extra}`;
}

/** Explica por qué no se puede seguir sin una persona y sale con código 1. */
function needsHuman(reason: string, scope: SkillScope, hint: string): void {
  console.error(pc.yellow(reason));
  console.error(`No decido por ti. Repite indicando qué hacer: ${pc.cyan(installCmd(scope, hint))}`);
  console.error(pc.dim(`  Agentes: ${AGENT_CHOICES}.`));
  process.exitCode = 1;
}

function printDetection(d: Detection, scope: SkillScope): void {
  if (d.native.length === 0 && d.adapt.length === 0) return;
  console.log(`Agentes detectados ${whereLabel(scope)}:`);
  for (const { agent, marker } of d.native) console.log(`  ${pc.green("●")} ${agent.label} (${marker}) — lee SKILL.md de forma nativa`);
  for (const { label, marker } of d.adapt) {
    console.log(`  ${pc.yellow("●")} ${label} (${marker}) — usa otro formato: tendrá que crear su propia versión de la skill`);
  }
  console.log("");
}

/** Pregunta qué agente se usa cuando no se detectó ninguno. null si se cancela. */
async function askAgent(scope: SkillScope): Promise<{ ids: AgentId[]; other: boolean } | null> {
  const options = AGENTS.filter((a) => supportsScope(a.id, scope)).map((a) => ({
    label: `${a.label} (${a.skillsDir[scope]}/)`,
    value: { ids: [a.id], other: false },
  }));
  options.push({ label: "Otro: no está en la lista (queda en .agents/skills/ y tu agente la adapta)", value: { ids: [], other: true } });
  return choose("¿Qué agente de código usas?", options);
}

interface InstallOpts {
  global: boolean;
  force: boolean;
  yes: boolean;
  agent?: string[];
}

async function install(opts: InstallOpts): Promise<void> {
  const scope: SkillScope = opts.global ? "global" : "project";
  const loc = await skillLocations();
  const interactive = isInteractive();

  // 1. Qué agentes: los indicados con --agent, o los detectados; si no hay, se pregunta.
  //    `native` leen SKILL.md tal cual; `adaptLabels` deberán crear su propia versión
  //    a partir de la copia en la carpeta neutra.
  let native: AgentId[];
  let adaptLabels: string[] = [];
  if (opts.agent?.length) {
    const parsed = parseAgentArgs(opts.agent);
    native = parsed.ids;
    if (parsed.other) adaptLabels = ["tu agente"];
  } else {
    const d = detectAgents(scope, loc);
    printDetection(d, scope);
    native = d.native.map((n) => n.agent.id);
    adaptLabels = d.adapt.map((a) => a.label);
    if (native.length === 0 && adaptLabels.length === 0) {
      const where = scope === "global" ? "tu carpeta personal" : "este proyecto";
      console.log(`No encontré carpetas de agentes de código en ${where} (.claude/, .agents/, .kiro/, .github/skills/, .cursor/…).`);
      console.log("Siguiente paso: dime qué agente usas y te muestro dónde quedaría la skill antes de instalarla.\n");
      if (!interactive) return needsHuman("No hay terminal interactiva para preguntarte qué agente usas.", scope, " --agent <agente> --yes");
      const picked = await askAgent(scope);
      if (!picked) {
        console.log("No se instaló nada.");
        return;
      }
      native = picked.ids;
      if (picked.other) adaptLabels = ["tu agente"];
      console.log("");
    }
  }
  let ids = adaptLabels.length > 0 && !native.includes(NEUTRAL_AGENT) ? [...native, NEUTRAL_AGENT] : native;

  // 2. Los agentes sin carpeta para este alcance se explican y se quitan del plan.
  for (const id of ids.filter((i) => !supportsScope(i, scope))) {
    console.log(pc.yellow(`${agentInfo(id).label} no tiene carpeta global de skills: instálala por proyecto (sin --global).`));
  }
  ids = ids.filter((i) => supportsScope(i, scope));
  if (ids.length === 0) {
    process.exitCode = 1;
    return;
  }

  // 3. El plan, antes de tocar nada.
  const plan = planInstall(scope, loc, ids);
  const neutralFile = `${shown(planInstall(scope, loc, [NEUTRAL_AGENT])[0]!.path)}/SKILL.md`;
  console.log(`Esto es lo que haría ${scopeLabel(scope)}:`);
  for (const a of plan) {
    const what =
      a.state === "absent"
        ? pc.green("crear")
        : a.state === "installed"
          ? pc.dim("ya está al día, sin cambios")
          : opts.force
            ? pc.yellow("reemplazar la versión distinta (--force)")
            : pc.yellow("hay una versión distinta: no se toca sin --force");
    console.log(`  → ${shown(a.path)}/SKILL.md  ${pc.dim(`(${a.agent.label})`)} · ${what}`);
  }
  if (adaptLabels.length > 0) {
    console.log(`  → Para ${adaptLabels.join(", ")}: después le pedirás que cree su propia versión a partir de ${neutralFile}.`);
  }

  const writes = plan.filter((a) => a.state === "absent" || (a.state === "outdated" && opts.force));
  const conflicts = plan.filter((a) => a.state === "outdated" && !opts.force);
  if (writes.length > 0) {
    if (!opts.yes) {
      if (!interactive) {
        const names = [...native.map((id) => AGENT_CLI_NAME[id]), ...(adaptLabels.length > 0 ? ["otro"] : [])];
        const agentsHint = opts.agent?.length ? "" : ` --agent ${names.join(",")}`;
        return needsHuman("No hay terminal interactiva para confirmar el plan.", scope, `${agentsHint} --yes${opts.force ? " --force" : ""}`);
      }
      console.log("");
      if (!(await confirm("¿Continuar?"))) {
        console.log("No se instaló nada.");
        return;
      }
    }
  } else if (conflicts.length === 0) {
    console.log(pc.dim("\nNada que instalar: la skill ya está al día."));
  }

  // 4. Aplicar y explicar el siguiente paso de cada agente.
  if (writes.length > 0) console.log("");
  for (const a of plan) {
    if (a.state === "installed") continue;
    const r = installSkill(a.agent.id, scope, loc, { force: opts.force });
    if (r.status === "conflict") continue;
    const verb = r.status === "updated" ? "Skill actualizada" : "Skill instalada";
    console.log(`${pc.green("✓")} ${verb} para ${a.agent.label}: ${shown(r.path)}`);
  }
  if (conflicts.length > 0) {
    console.error(pc.yellow(`\nNo se tocó: ${conflicts.map((c) => shown(c.path)).join(", ")} (versión distinta, quizá editada a mano).`));
    console.error(`Para reemplazarla: ${pc.cyan(installCmd(scope, `${opts.agent?.length ? ` --agent ${opts.agent.join(",")}` : ""} --force`))}`);
    process.exitCode = 1;
  }

  // Solo se explica el uso de lo que quedó instalado (no de lo que se saltó por conflicto).
  const ready = plan.filter((a) => !conflicts.includes(a));
  if (ready.length === 0) return;
  const neutralReady = ready.some((a) => a.agent.id === NEUTRAL_AGENT);
  console.log(pc.bold("\nCómo usarla:"));
  for (const a of ready) if (native.includes(a.agent.id)) console.log(`  · ${a.agent.invoke}`);
  if (adaptLabels.length > 0 && neutralReady) {
    console.log(`  · En ${adaptLabels.join(", ")}, pega esto una vez: ${pc.cyan(`«${adaptPrompt(neutralFile)}»`)}`);
  }
  if (scope === "project") {
    const dirs = [...new Set(ready.map((a) => a.agent.skillsDir.project))].map((d) => `${d}/${SKILL_NAME}`);
    console.log(pc.dim(`  Inclúyela en git (${dirs.join(", ")}) para que tu equipo también la tenga.`));
  }
}

async function uninstall(opts: { global: boolean; yes: boolean; agent?: string[] }): Promise<void> {
  const scope: SkillScope = opts.global ? "global" : "project";
  const loc = await skillLocations();
  const only = opts.agent?.length ? new Set(parseAgentArgs(opts.agent).ids) : null;
  const found = skillStatus(loc).filter((s) => s.scope === scope && s.state !== "absent" && (!only || only.has(s.agent.id)));
  if (found.length === 0) {
    console.log(`No había skill instalada ${scopeLabel(scope)}.`);
    return;
  }
  console.log(`Se quitaría la skill ${scopeLabel(scope)} de:`);
  for (const s of found) {
    console.log(`  → ${shown(s.path)}  ${pc.dim(`(${s.agent.label}${s.state === "outdated" ? ", versión distinta" : ""})`)}`);
  }
  if (!opts.yes) {
    if (!isInteractive()) {
      console.error(pc.yellow("No hay terminal interactiva para confirmar."));
      console.error(`No decido por ti. Repite con: ${pc.cyan(`npx @fadacode/codechess-analyzer skill uninstall${opts.global ? " --global" : ""} --yes`)}`);
      process.exitCode = 1;
      return;
    }
    console.log("");
    if (!(await confirm("¿Quitarla?", { defaultYes: false }))) {
      console.log("No se quitó nada.");
      return;
    }
  }
  for (const s of found) {
    const r = uninstallSkill(s.agent.id, scope, loc);
    if (r.status === "removed") console.log(`${pc.green("✓")} Skill quitada (${s.agent.label}): ${shown(r.path)}`);
  }
}

const collect = (value: string, prev: string[] = []) => [...prev, value];

export function registerSkillCommands(program: Command): void {
  const skill = program
    .command("skill")
    .description(`Skill genérica ${SKILL_NAME} para tu agente de código (Claude Code, Codex, Kiro, Copilot…): IA sin API key.`);

  skill
    .command("install")
    .description("Detecta tus agentes de código, te muestra dónde quedaría la skill y pregunta antes de instalarla.")
    .option("--agent <agente>", `instalar para este agente en lugar de detectar (${AGENT_CHOICES}); repetible o separado por comas`, collect)
    .option("--global", "instalarla para todos tus repos (carpeta personal) en lugar de solo este proyecto", false)
    .option("--yes", "aceptar el plan mostrado sin preguntar (para scripts y agentes)", false)
    .option("--force", "reemplazar una versión distinta ya instalada", false)
    .action(install);

  skill
    .command("uninstall")
    .description("Muestra dónde está instalada la skill y pregunta antes de quitarla.")
    .option("--agent <agente>", `quitarla solo de este agente (${AGENT_CHOICES})`, collect)
    .option("--global", "quitar la instalada para todos tus repos", false)
    .option("--yes", "quitar sin preguntar", false)
    .action(uninstall);
}

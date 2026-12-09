/**
 * Instalación de la skill genérica `codechess-review` (ADR-009, ADR-010).
 * La skill viaja dentro del paquete npm (`skills/`) y se copia en la carpeta de skills
 * de cada agente elegido (ver `agents.ts`):
 *   - proyecto (por defecto): <repo>/<carpeta del agente>/codechess-review — se
 *     versiona con el repo y todo el equipo la tiene.
 *   - global (--global): ~/<carpeta del agente>/codechess-review — todos los repos.
 * Nada se escribe sin que la CLI haya mostrado el plan y el usuario lo haya confirmado.
 */
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { AGENTS, type AgentId, type AgentInfo, agentInfo } from "./agents.js";
import { PACKAGE_NAME } from "../package-info.js";

export const SKILL_NAME = "codechess-review";

export type SkillScope = "global" | "project";

export interface SkillLocations {
  /** Carpeta personal (por defecto, os.homedir()). */
  home?: string;
  /** Raíz del repo actual (instalación por proyecto, la de por defecto). */
  projectRoot: string;
}

export class SkillError extends Error {
  override name = "SkillError";
}

/**
 * Ruta de la skill empaquetada. Desde `dist/` (paquete instalado) está en `../skills`;
 * desde `src/skill/` (tests y desarrollo), en `../../skills`.
 */
export function packagedSkillPath(): string {
  const candidates = [
    new URL(`../skills/${SKILL_NAME}/SKILL.md`, import.meta.url),
    new URL(`../../skills/${SKILL_NAME}/SKILL.md`, import.meta.url),
  ].map((u) => fileURLToPath(u));
  const found = candidates.find((p) => existsSync(p));
  if (!found) throw new Error(`No se encontró la skill empaquetada (${SKILL_NAME}). Reinstala CodeChess.`);
  return found;
}

/** Marcador de SKILL.md que se reemplaza por la versión del paquete al instalar. */
export const VERSION_PLACEHOLDER = "{{CODECHESS_VERSION}}";

function packageVersion(): string {
  for (const rel of ["../package.json", "../../package.json"]) {
    const path = fileURLToPath(new URL(rel, import.meta.url));
    if (!existsSync(path)) continue;
    const pkg = JSON.parse(readFileSync(path, "utf8")) as { name?: string; version?: string };
    if (pkg.name === PACKAGE_NAME && pkg.version) return pkg.version;
  }
  throw new Error("No se encontró el package.json de CodeChess. Reinstala CodeChess.");
}

/**
 * Contenido de la skill tal como se instala: con la versión del paquete fijada, para que
 * `npx @fadacode/codechess-analyzer@<versión>` ejecute siempre la misma CodeChess que escribió la skill.
 */
export function packagedSkill(): string {
  return readFileSync(packagedSkillPath(), "utf8").replaceAll(VERSION_PLACEHOLDER, packageVersion());
}

/**
 * En el proyecto, la carpeta de la skill viene del repositorio, que puede ser ajeno: un
 * symlink en el camino (`.claude`, `.claude/skills`, la carpeta o el SKILL.md) haría que
 * se escriba o borre fuera del repo. Se rechaza.
 */
function assertNoSymlinks(base: string, target: string): void {
  const parts = relative(base, target).split(sep).filter(Boolean);
  let current = base;
  for (const part of parts) {
    current = join(current, part);
    let isLink: boolean;
    try {
      isLink = lstatSync(current).isSymbolicLink();
    } catch {
      return; // no existe: lo que sigue tampoco
    }
    if (isLink) {
      throw new SkillError(`${current} es un enlace simbólico: por seguridad, CodeChess no escribe ni borra a través de él.`);
    }
  }
}

/** ¿El agente tiene carpeta de skills para este alcance? (Copilot no tiene global.) */
export function supportsScope(agent: AgentId, scope: SkillScope): boolean {
  return agentInfo(agent).skillsDir[scope] !== null;
}

export function skillDir(agent: AgentId, scope: SkillScope, loc: SkillLocations): string {
  const info = agentInfo(agent);
  const rel = info.skillsDir[scope];
  if (rel === null) {
    throw new SkillError(`${info.label} no tiene carpeta ${scope === "global" ? "global" : "de proyecto"} de skills: instálala por proyecto.`);
  }
  const base = scope === "global" ? (loc.home ?? homedir()) : loc.projectRoot;
  return join(base, ...rel.split("/"), SKILL_NAME);
}

export type SkillState = "installed" | "outdated" | "absent";

function stateAt(dir: string, packaged: string): SkillState {
  const file = join(dir, "SKILL.md");
  if (!existsSync(file)) return "absent";
  return readFileSync(file, "utf8") === packaged ? "installed" : "outdated";
}

export interface SkillStatusEntry {
  agent: AgentInfo;
  scope: SkillScope;
  path: string;
  state: SkillState;
}

/** Estado de la skill en cada carpeta de agente que existe para cada alcance. */
export function skillStatus(loc: SkillLocations): SkillStatusEntry[] {
  const packaged = packagedSkill();
  return AGENTS.flatMap((agent) =>
    (["project", "global"] as const).flatMap((scope) => {
      if (!supportsScope(agent.id, scope)) return [];
      const path = skillDir(agent.id, scope, loc);
      return [{ agent, scope, path, state: stateAt(path, packaged) }];
    }),
  );
}

export interface InstallAction {
  agent: AgentInfo;
  path: string;
  /** Estado actual: absent → se crea; installed → nada que hacer; outdated → requiere --force. */
  state: SkillState;
}

/** Qué haría `installSkill` para cada agente, sin escribir nada. */
export function planInstall(scope: SkillScope, loc: SkillLocations, agents: readonly AgentId[]): InstallAction[] {
  const packaged = packagedSkill();
  return agents.map((id) => {
    const path = skillDir(id, scope, loc);
    return { agent: agentInfo(id), path, state: stateAt(path, packaged) };
  });
}

export type InstallResult =
  | { status: "installed" | "updated" | "unchanged"; path: string }
  | { status: "conflict"; path: string };

export function installSkill(
  agent: AgentId,
  scope: SkillScope,
  loc: SkillLocations,
  opts: { force?: boolean } = {},
): InstallResult {
  const packaged = packagedSkill();
  const dir = skillDir(agent, scope, loc);
  const state = stateAt(dir, packaged);
  if (state === "installed") return { status: "unchanged", path: dir };
  // Una versión distinta pudo haber sido editada a mano: no se pisa sin --force.
  if (state === "outdated" && !opts.force) return { status: "conflict", path: dir };
  if (scope === "project") assertNoSymlinks(loc.projectRoot, join(dir, "SKILL.md"));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "SKILL.md"), packaged);
  return { status: state === "outdated" ? "updated" : "installed", path: dir };
}

export function uninstallSkill(
  agent: AgentId,
  scope: SkillScope,
  loc: SkillLocations,
): { status: "removed" | "absent"; path: string } {
  const dir = skillDir(agent, scope, loc);
  const file = join(dir, "SKILL.md");
  if (!existsSync(file)) return { status: "absent", path: dir };
  if (scope === "project") assertNoSymlinks(loc.projectRoot, file);
  // Solo se borra lo que instaló CodeChess; la carpeta, solo si quedó vacía.
  rmSync(file, { force: true });
  if (readdirSync(dir).length === 0) rmdirSync(dir);
  return { status: "removed", path: dir };
}

/**
 * Agentes de código que pueden usar la skill genérica `codechess-review` (ADR-010).
 *
 * La skill sigue el formato abierto Agent Skills (carpeta con `SKILL.md`). Los agentes
 * de `AGENTS` lo leen de forma nativa: CodeChess copia el archivo en su carpeta. Los de
 * `ADAPT_AGENTS` se reconocen pero su formato no está confirmado: la skill queda en la
 * carpeta neutra del estándar (`.agents/skills/`) y el propio agente crea su versión
 * siguiendo la sección 0 de la skill.
 */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { SkillLocations, SkillScope } from "./install.js";

export type AgentId = "claude" | "agents" | "kiro" | "copilot";

export interface AgentInfo {
  id: AgentId;
  label: string;
  /** Rutas (relativas al repo o a la carpeta personal) que indican que el agente se usa. */
  markers: Record<SkillScope, readonly string[]>;
  /** Carpeta de skills; null si el agente no tiene una para ese alcance. */
  skillsDir: Record<SkillScope, string | null>;
  /** Cómo invocar la skill una vez instalada. */
  invoke: string;
}

export const AGENTS: readonly AgentInfo[] = [
  {
    id: "claude",
    label: "Claude Code",
    markers: { project: [".claude"], global: [".claude"] },
    skillsDir: { project: ".claude/skills", global: ".claude/skills" },
    invoke: "En Claude Code escribe /codechess-review (si ya estaba abierto, inicia una conversación nueva).",
  },
  {
    id: "agents",
    label: "Codex y agentes del estándar Agent Skills",
    markers: { project: [".agents", ".codex", "AGENTS.md"], global: [".agents", ".codex"] },
    skillsDir: { project: ".agents/skills", global: ".agents/skills" },
    invoke: "En Codex (u otro agente del estándar) pídele «revisa mis cambios con CodeChess» o elige codechess-review en su lista de skills.",
  },
  {
    id: "kiro",
    label: "Kiro",
    markers: { project: [".kiro"], global: [".kiro"] },
    skillsDir: { project: ".kiro/skills", global: ".kiro/skills" },
    invoke: "En Kiro escribe /codechess-review o pídele «revisa mis cambios con CodeChess».",
  },
  {
    id: "copilot",
    label: "GitHub Copilot",
    markers: {
      project: [".github/copilot-instructions.md", ".github/skills", ".github/instructions", ".github/prompts"],
      global: [],
    },
    skillsDir: { project: ".github/skills", global: null },
    invoke: "En el chat de GitHub Copilot (modo agente) pídele «revisa mis cambios con CodeChess».",
  },
];

/** Agentes reconocidos cuyo formato de skills no está confirmado: se adaptan solos. */
export const ADAPT_AGENTS: ReadonlyArray<{ label: string; markers: Record<SkillScope, readonly string[]> }> = [
  { label: "Cursor", markers: { project: [".cursor"], global: [".cursor"] } },
  { label: "Gemini CLI", markers: { project: [".gemini", "GEMINI.md"], global: [".gemini"] } },
  { label: "Windsurf", markers: { project: [".windsurf"], global: [".codeium/windsurf"] } },
];

/** Agente que se usa cuando el del usuario no está en la lista: la carpeta neutra. */
export const NEUTRAL_AGENT: AgentId = "agents";

export function agentInfo(id: AgentId): AgentInfo {
  const info = AGENTS.find((a) => a.id === id);
  if (!info) throw new Error(`Agente desconocido: ${id}`);
  return info;
}

/** Nombres que acepta `--agent`. `otro` instala en la carpeta neutra y pide adaptarla. */
const AGENT_ALIASES: Record<string, AgentId | "other"> = {
  claude: "claude",
  "claude-code": "claude",
  agents: "agents",
  codex: "agents",
  kiro: "kiro",
  copilot: "copilot",
  github: "copilot",
  otro: "other",
  other: "other",
};

export const AGENT_CHOICES = "claude, codex, kiro, copilot, otro";

export class AgentArgError extends Error {
  override name = "AgentArgError";
}

/**
 * Interpreta `--agent` (repetible o separado por comas). `ids` son los agentes con
 * soporte nativo; `other` indica que además se pidió la versión para adaptar.
 */
export function parseAgentArgs(values: readonly string[]): { ids: AgentId[]; other: boolean } {
  const ids = new Set<AgentId>();
  let other = false;
  for (const raw of values.flatMap((v) => v.split(","))) {
    const name = raw.trim().toLowerCase();
    if (!name) continue;
    const id = AGENT_ALIASES[name];
    if (!id) throw new AgentArgError(`Agente desconocido: "${raw.trim()}". Usa uno de: ${AGENT_CHOICES}.`);
    if (id === "other") other = true;
    else ids.add(id);
  }
  return { ids: [...ids], other };
}

export interface Detection {
  /** Agentes que leen SKILL.md de forma nativa, con el marcador encontrado. */
  native: Array<{ agent: AgentInfo; marker: string }>;
  /** Agentes reconocidos que tendrán que adaptar la skill genérica. */
  adapt: Array<{ label: string; marker: string }>;
}

function baseDir(scope: SkillScope, loc: SkillLocations): string {
  return scope === "global" ? (loc.home ?? homedir()) : loc.projectRoot;
}

/** Busca, sin escribir nada, qué agentes se usan en el repo (o en la carpeta personal). */
export function detectAgents(scope: SkillScope, loc: SkillLocations): Detection {
  const base = baseDir(scope, loc);
  const found = (markers: readonly string[]) => markers.find((m) => existsSync(join(base, m)));
  const native = AGENTS.flatMap((agent) => {
    const marker = found(agent.markers[scope]);
    return marker ? [{ agent, marker }] : [];
  });
  const adapt = ADAPT_AGENTS.flatMap((a) => {
    const marker = found(a.markers[scope]);
    return marker ? [{ label: a.label, marker }] : [];
  });
  return { native, adapt };
}

/** Frase para pegar en un agente que debe crear su propia versión de la skill. */
export function adaptPrompt(skillFile: string): string {
  return `Lee ${skillFile} y créala como skill o comando nativo tuyo, siguiendo su sección 0.`;
}

import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { AgentArgError, adaptPrompt, detectAgents, parseAgentArgs } from "./agents.js";

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function project(...markers: string[]) {
  const home = mkdtempSync(join(tmpdir(), "codechess-home-"));
  const projectRoot = mkdtempSync(join(tmpdir(), "codechess-proj-"));
  dirs.push(home, projectRoot);
  for (const m of markers) {
    if (m.endsWith(".md")) {
      mkdirSync(join(projectRoot, m, ".."), { recursive: true });
      writeFileSync(join(projectRoot, m), "");
    } else mkdirSync(join(projectRoot, m), { recursive: true });
  }
  return { home, projectRoot };
}

describe("detectAgents", () => {
  it("detecta los agentes con formato nativo por sus carpetas", () => {
    const loc = project(".claude", ".kiro");
    const d = detectAgents("project", loc);
    expect(d.native.map((n) => [n.agent.id, n.marker])).toEqual([
      ["claude", ".claude"],
      ["kiro", ".kiro"],
    ]);
    expect(d.adapt).toEqual([]);
  });

  it("Codex y el estándar se reconocen por .agents/, .codex/ o AGENTS.md; Copilot no por .github/ a secas", () => {
    expect(detectAgents("project", project("AGENTS.md")).native.map((n) => n.agent.id)).toEqual(["agents"]);
    expect(detectAgents("project", project(".github/workflows")).native).toEqual([]);
    expect(detectAgents("project", project(".github/copilot-instructions.md")).native.map((n) => n.agent.id)).toEqual(["copilot"]);
  });

  it("sin marcadores no detecta nada (y no escribe nada)", () => {
    const loc = project();
    expect(detectAgents("project", loc)).toEqual({ native: [], adapt: [] });
    expect(readdirSync(loc.projectRoot)).toEqual([]);
  });

  it("los agentes sin formato confirmado quedan como 'necesita adaptación'", () => {
    const d = detectAgents("project", project(".cursor"));
    expect(d.native).toEqual([]);
    expect(d.adapt).toEqual([{ label: "Cursor", marker: ".cursor" }]);
  });

  it("el alcance global mira la carpeta personal, no el repo", () => {
    const loc = project(".kiro");
    mkdirSync(join(loc.home, ".claude"));
    expect(detectAgents("global", loc).native.map((n) => n.agent.id)).toEqual(["claude"]);
  });
});

describe("parseAgentArgs", () => {
  it("acepta alias, repeticiones y comas", () => {
    expect(parseAgentArgs(["codex,kiro", "claude-code", "codex"])).toEqual({ ids: ["agents", "kiro", "claude"], other: false });
    expect(parseAgentArgs(["otro"])).toEqual({ ids: [], other: true });
  });

  it("rechaza un agente desconocido indicando los válidos", () => {
    expect(() => parseAgentArgs(["vim"])).toThrow(AgentArgError);
    expect(() => parseAgentArgs(["vim"])).toThrow(/claude, codex, kiro, copilot, otro/);
  });
});

it("la frase de adaptación apunta al archivo y a la sección 0", () => {
  expect(adaptPrompt(".agents/skills/codechess-review/SKILL.md")).toMatch(/\.agents\/skills\/codechess-review\/SKILL\.md.*sección 0/);
});

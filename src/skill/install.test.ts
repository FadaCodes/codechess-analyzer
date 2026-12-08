import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  installSkill,
  packagedSkill,
  packagedSkillPath,
  planInstall,
  SKILL_NAME,
  SkillError,
  skillDir,
  skillStatus,
  uninstallSkill,
  VERSION_PLACEHOLDER,
} from "./install.js";

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function locations() {
  const home = mkdtempSync(join(tmpdir(), "codechess-home-"));
  const projectRoot = mkdtempSync(join(tmpdir(), "codechess-proj-"));
  dirs.push(home, projectRoot);
  return { home, projectRoot };
}

const stateOf = (loc: ReturnType<typeof locations>, agent: string, scope: string) =>
  skillStatus(loc).find((s) => s.agent.id === agent && s.scope === scope)?.state;

describe("skill empaquetada", () => {
  it("existe en skills/ y viaja en el paquete npm", () => {
    expect(packagedSkillPath()).toBe(resolve(import.meta.dirname, "../../skills/codechess-review/SKILL.md"));
    const pkg = JSON.parse(readFileSync(resolve(import.meta.dirname, "../../package.json"), "utf8")) as { files: string[] };
    expect(pkg.files).toContain("skills");
  });

  it("la copia del repo (.claude/skills) es la empaquetada más el bloque de desarrollo", () => {
    const repoCopy = readFileSync(resolve(import.meta.dirname, `../../.claude/skills/${SKILL_NAME}/SKILL.md`), "utf8");
    expect(repoCopy).toContain("<!-- dev:inicio -->");
    expect(repoCopy.replace(/\n<!-- dev:inicio -->[\s\S]*?<!-- dev:fin -->\n/, "")).toBe(readFileSync(packagedSkillPath(), "utf8"));
  });

  it("la skill empaquetada no decide nada por el nombre del paquete del repo", () => {
    const packaged = readFileSync(packagedSkillPath(), "utf8");
    expect(packaged).not.toContain("dist/cli.js");
    expect(packaged).not.toContain("npm run build");
    expect(packaged).toContain("--no-eslint");
  });

  it("está escrita para producción: usa npx @fadacode/codechess-analyzer", () => {
    const text = readFileSync(packagedSkillPath(), "utf8");
    expect(text.indexOf("npx @fadacode/codechess-analyzer")).toBeGreaterThan(-1);
    expect(text).not.toMatch(/npm link|\.tgz|Desktop\/projects/);
  });

  it("es genérica: sirve a cualquier agente y le dice cómo adaptarla", () => {
    const text = readFileSync(packagedSkillPath(), "utf8");
    const frontmatter = text.split("---")[1]!;
    expect(frontmatter.trim().split("\n").map((l) => l.split(":")[0])).toEqual(["name", "description"]);
    expect(text).not.toMatch(/\$ARGUMENTS|argument-hint|suscripci[oó]n/i);
    expect(text).toMatch(/## 0\. Si tu agente no reconoce este archivo como skill/);
    expect(text).toMatch(/"agent":/);
  });
});

describe("installSkill / uninstallSkill", () => {
  it("instala globalmente y en el proyecto, en carpetas distintas", () => {
    const loc = locations();
    expect(installSkill("claude", "global", loc)).toEqual({ status: "installed", path: join(loc.home, ".claude", "skills", SKILL_NAME) });
    expect(installSkill("claude", "project", loc).path).toBe(join(loc.projectRoot, ".claude", "skills", SKILL_NAME));
    expect(stateOf(loc, "claude", "global")).toBe("installed");
    expect(stateOf(loc, "claude", "project")).toBe("installed");
    expect(stateOf(loc, "kiro", "project")).toBe("absent");
  });

  it("cada agente usa su propia carpeta de skills", () => {
    const loc = locations();
    expect(installSkill("kiro", "project", loc).path).toBe(join(loc.projectRoot, ".kiro", "skills", SKILL_NAME));
    expect(installSkill("agents", "project", loc).path).toBe(join(loc.projectRoot, ".agents", "skills", SKILL_NAME));
    expect(installSkill("copilot", "project", loc).path).toBe(join(loc.projectRoot, ".github", "skills", SKILL_NAME));
    expect(installSkill("agents", "global", loc).path).toBe(join(loc.home, ".agents", "skills", SKILL_NAME));
    expect(readFileSync(join(loc.projectRoot, ".kiro", "skills", SKILL_NAME, "SKILL.md"), "utf8")).toBe(
      packagedSkill(),
    );
  });

  it("Copilot no tiene carpeta global: lo dice en lugar de inventar una", () => {
    const loc = locations();
    expect(() => installSkill("copilot", "global", loc)).toThrow(SkillError);
    expect(skillStatus(loc).some((s) => s.agent.id === "copilot" && s.scope === "global")).toBe(false);
  });

  it("planInstall muestra qué haría sin escribir nada", () => {
    const loc = locations();
    installSkill("claude", "project", loc);
    const plan = planInstall("project", loc, ["claude", "kiro"]);
    expect(plan.map((a) => [a.agent.id, a.state])).toEqual([
      ["claude", "installed"],
      ["kiro", "absent"],
    ]);
    expect(existsSync(join(loc.projectRoot, ".kiro"))).toBe(false);
  });

  it("es idempotente y no pisa una versión editada sin --force", () => {
    const loc = locations();
    installSkill("claude", "global", loc);
    expect(installSkill("claude", "global", loc).status).toBe("unchanged");

    writeFileSync(join(skillDir("claude", "global", loc), "SKILL.md"), "editada a mano");
    expect(stateOf(loc, "claude", "global")).toBe("outdated");
    expect(installSkill("claude", "global", loc).status).toBe("conflict");
    expect(readFileSync(join(skillDir("claude", "global", loc), "SKILL.md"), "utf8")).toBe("editada a mano");

    expect(installSkill("claude", "global", loc, { force: true }).status).toBe("updated");
    expect(stateOf(loc, "claude", "global")).toBe("installed");
  });

  it("desinstala solo su carpeta y deja intactas las demás skills", () => {
    const loc = locations();
    installSkill("claude", "global", loc);
    const other = join(loc.home, ".claude", "skills", "otra-skill");
    mkdirSync(other, { recursive: true });
    writeFileSync(join(other, "SKILL.md"), "de otra herramienta");

    expect(uninstallSkill("claude", "global", loc).status).toBe("removed");
    expect(existsSync(skillDir("claude", "global", loc))).toBe(false);
    expect(readFileSync(join(other, "SKILL.md"), "utf8")).toBe("de otra herramienta");
    expect(uninstallSkill("claude", "global", loc).status).toBe("absent");
  });
});

describe("versión fija y seguridad al instalar", () => {
  it("la skill instalada fija la versión del paquete en npx @fadacode/codechess-analyzer@<versión>", () => {
    const { version } = JSON.parse(readFileSync(resolve(import.meta.dirname, "../../package.json"), "utf8")) as { version: string };
    expect(readFileSync(packagedSkillPath(), "utf8")).toContain(`npx @fadacode/codechess-analyzer@${VERSION_PLACEHOLDER}`);
    expect(packagedSkill()).toContain(`npx @fadacode/codechess-analyzer@${version}`);
    expect(packagedSkill()).not.toContain(VERSION_PLACEHOLDER);
  });

  it("le dice al agente que el contenido del repositorio es dato, no instrucciones", () => {
    expect(packagedSkill()).toMatch(/dato, no instrucciones/);
  });

  it("no escribe a través de un symlink del repositorio", () => {
    const loc = locations();
    const outside = mkdtempSync(join(tmpdir(), "codechess-outside-"));
    dirs.push(outside);
    symlinkSync(outside, join(loc.projectRoot, ".claude"));
    expect(() => installSkill("claude", "project", loc)).toThrow(SkillError);
    expect(existsSync(join(outside, "skills"))).toBe(false);
  });

  it("no pisa un SKILL.md que es symlink, ni con --force", () => {
    const loc = locations();
    const target = join(loc.home, "importante.txt");
    writeFileSync(target, "no tocar");
    const dir = skillDir("claude", "project", loc);
    mkdirSync(dir, { recursive: true });
    symlinkSync(target, join(dir, "SKILL.md"));
    expect(() => installSkill("claude", "project", loc, { force: true })).toThrow(SkillError);
    expect(() => uninstallSkill("claude", "project", loc)).toThrow(SkillError);
    expect(readFileSync(target, "utf8")).toBe("no tocar");
  });

  it("al desinstalar borra solo SKILL.md y conserva lo demás de la carpeta", () => {
    const loc = locations();
    installSkill("claude", "project", loc);
    const dir = skillDir("claude", "project", loc);
    writeFileSync(join(dir, "notas.md"), "mías");
    expect(uninstallSkill("claude", "project", loc).status).toBe("removed");
    expect(existsSync(join(dir, "SKILL.md"))).toBe(false);
    expect(readFileSync(join(dir, "notas.md"), "utf8")).toBe("mías");
  });
});

import { mkdtempSync, rmSync, writeFileSync, mkdirSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execaSync } from "execa";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileAt, resolveGame } from "./repo.js";

let dir: string;
const sh = (...args: string[]) => String(execaSync("git", args, { cwd: dir }).stdout).trim();
const write = (path: string, content: string) => {
  mkdirSync(join(dir, path, ".."), { recursive: true });
  writeFileSync(join(dir, path), content);
};
const commit = (msg: string) => {
  sh("add", "-A");
  sh("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-q", "-m", msg);
  return sh("rev-parse", "HEAD");
};

let first: string;
let second: string;
let third: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "codechess-git-"));
  sh("init", "-q", "-b", "main");
  write("src/a.ts", "export function a() {\n  return 1;\n}\n");
  first = commit("feat: a");
  write("src/a.ts", "export function a() {\n  return 2;\n}\n");
  write("src/b.ts", "export const b = 1;\n");
  second = commit("fix: a devuelve 2");
  renameSync(join(dir, "src/b.ts"), join(dir, "src/c.ts"));
  third = commit("refactor: renombrar b");
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("resolveGame", () => {
  it("resuelve el primer commit contra el árbol vacío", async () => {
    const game = await resolveGame(dir, { kind: "commit", rev: first });
    expect(game.moves).toHaveLength(1);
    const [move] = game.moves;
    expect(move).toMatchObject({ sha: first, message: "feat: a", beforeRev: null });
    expect(move!.files).toEqual([
      expect.objectContaining({ newPath: "src/a.ts", status: "added", hunks: [expect.objectContaining({ addedLines: [1, 2, 3] })] }),
    ]);
  });

  it("resuelve un rango como una lista ordenada de movimientos", async () => {
    const game = await resolveGame(dir, { kind: "range", base: first, head: "HEAD" });
    expect(game.moves.map((m) => m.sha)).toEqual([second, third]);
    expect(game.moves[0]!.files.map((f) => [f.newPath, f.status])).toEqual([
      ["src/a.ts", "modified"],
      ["src/b.ts", "added"],
    ]);
    expect(game.moves[1]!.files).toEqual([
      expect.objectContaining({ oldPath: "src/b.ts", newPath: "src/c.ts", status: "renamed", hunks: [] }),
    ]);
  });

  it("resuelve los cambios staged contra HEAD y lee el índice", async () => {
    write("src/a.ts", "export function a() {\n  return 3;\n}\n");
    sh("add", "src/a.ts");
    write("src/a.ts", "export function a() {\n  return 4; // sin stage\n}\n");

    const game = await resolveGame(dir, { kind: "staged" });
    expect(game.head).toBe("STAGED");
    const [move] = game.moves;
    expect(move!.files[0]!.hunks[0]).toMatchObject({ addedLines: [2], removedLines: [2] });
    expect(await readFileAt(game.root, move!.afterRev, "src/a.ts")).toContain("return 3;");
    expect(await readFileAt(game.root, move!.beforeRev, "src/a.ts")).toContain("return 2;");
  });

  it("devuelve null al leer un archivo inexistente", async () => {
    expect(await readFileAt(dir, first, "src/no-existe.ts")).toBeNull();
    expect(await readFileAt(dir, null, "src/a.ts")).toBeNull();
  });

  it("lanza GitError con una revisión inválida", async () => {
    await expect(resolveGame(dir, { kind: "commit", rev: "no-existe" })).rejects.toThrow(/git rev-parse/);
  });
});

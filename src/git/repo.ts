/**
 * Acceso a git: resuelve una partida (staged, commit o rango) en movimientos
 * con sus diffs y permite leer cada archivo antes y después del movimiento.
 */
import { execa } from "execa";
import { type FileDiff, parseUnifiedDiff } from "./diff-parser.js";

export type GameSpec =
  | { kind: "staged" }
  | { kind: "commit"; rev: string }
  | { kind: "range"; base: string; head: string };

export interface RawMove {
  /** SHA del commit, o "STAGED". */
  sha: string;
  message: string;
  /** Revisión "antes" (null si no existe: primer commit del repo). */
  beforeRev: string | null;
  /** Revisión "después"; ":" representa el índice (área staged). */
  afterRev: string;
  files: FileDiff[];
}

export interface RawGame {
  root: string;
  base: string;
  head: string;
  moves: RawMove[];
}

/** Hash del árbol vacío de git: sirve como "antes" del primer commit. */
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

const DIFF_FLAGS = ["-U0", "-M", "--no-color", "--no-ext-diff", "--no-textconv"];

export class GitError extends Error {
  override name = "GitError";
}

async function git(cwd: string, args: string[], opts: { allowFail?: boolean } = {}): Promise<string> {
  const r = await execa("git", args, { cwd, reject: false, stripFinalNewline: false });
  if (r.exitCode !== 0 && !opts.allowFail) {
    throw new GitError(`git ${args.join(" ")} falló: ${String(r.stderr).trim()}`);
  }
  return String(r.stdout);
}

/** `-c core.quotePath=false` evita que git escape rutas no ASCII (debe ir antes de `diff`). */
function diffArgs(...rest: string[]): string[] {
  return ["-c", "core.quotePath=false", "diff", ...DIFF_FLAGS, ...rest];
}

export async function repoRoot(cwd: string): Promise<string> {
  return (await git(cwd, ["rev-parse", "--show-toplevel"])).trim();
}

async function hasHead(root: string): Promise<boolean> {
  const r = await execa("git", ["rev-parse", "--verify", "--quiet", "HEAD"], { cwd: root, reject: false });
  return r.exitCode === 0;
}

async function resolveSha(root: string, rev: string): Promise<string> {
  return (await git(root, ["rev-parse", "--verify", `${rev}^{commit}`])).trim();
}

async function parentOf(root: string, sha: string): Promise<string | null> {
  const r = await execa("git", ["rev-parse", "--verify", "--quiet", `${sha}^`], { cwd: root, reject: false });
  return r.exitCode === 0 ? String(r.stdout).trim() : null;
}

async function commitMove(root: string, sha: string): Promise<RawMove> {
  const parent = await parentOf(root, sha);
  const [message, diff] = await Promise.all([
    git(root, ["log", "-1", "--format=%B", sha]),
    git(root, diffArgs(parent ?? EMPTY_TREE, sha)),
  ]);
  return { sha, message: message.trim(), beforeRev: parent, afterRev: sha, files: parseUnifiedDiff(diff) };
}

export async function resolveGame(cwd: string, spec: GameSpec): Promise<RawGame> {
  const root = await repoRoot(cwd);

  if (spec.kind === "staged") {
    const head = (await hasHead(root)) ? await resolveSha(root, "HEAD") : null;
    const diff = await git(root, diffArgs("--cached", head ?? EMPTY_TREE));
    return {
      root,
      base: head ?? EMPTY_TREE,
      head: "STAGED",
      moves: [{ sha: "STAGED", message: "", beforeRev: head, afterRev: ":", files: parseUnifiedDiff(diff) }],
    };
  }

  if (spec.kind === "commit") {
    const sha = await resolveSha(root, spec.rev);
    const move = await commitMove(root, sha);
    return { root, base: move.beforeRev ?? EMPTY_TREE, head: sha, moves: [move] };
  }

  const base = await resolveSha(root, spec.base);
  const head = await resolveSha(root, spec.head);
  const list = (await git(root, ["rev-list", "--reverse", "--no-merges", `${base}..${head}`]))
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  const moves = await Promise.all(list.map((sha) => commitMove(root, sha)));
  return { root, base, head, moves };
}

/**
 * Lee un archivo en una revisión. `rev` = ":" lee el índice.
 * Devuelve null si el archivo no existe en esa revisión.
 */
export async function readFileAt(root: string, rev: string | null, path: string): Promise<string | null> {
  if (rev === null) return null;
  const spec = rev === ":" ? `:${path}` : `${rev}:${path}`;
  const r = await execa("git", ["show", spec], { cwd: root, reject: false, stripFinalNewline: false });
  return r.exitCode === 0 ? String(r.stdout) : null;
}

/**
 * Diff entre dos directorios fuera de un repo (lo usa el corpus).
 * Las rutas devueltas son relativas a cada directorio.
 */
export async function diffDirectories(parent: string, before: string, after: string): Promise<FileDiff[]> {
  const r = await execa("git", diffArgs("--no-index", before, after), { cwd: parent, reject: false });
  // --no-index devuelve 1 cuando hay diferencias.
  if (r.exitCode !== 0 && r.exitCode !== 1) {
    throw new GitError(`git diff --no-index falló: ${String(r.stderr).trim()}`);
  }
  const strip = (p: string | null, dir: string) => (p !== null && p.startsWith(`${dir}/`) ? p.slice(dir.length + 1) : p);
  return parseUnifiedDiff(String(r.stdout)).map((f) => ({
    ...f,
    oldPath: strip(f.oldPath, before),
    newPath: strip(f.newPath, after),
  }));
}

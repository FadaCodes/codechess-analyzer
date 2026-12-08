/**
 * Parser del formato de diff unificado de git (`git diff -U0 -M`).
 * No ejecuta git: recibe el texto y devuelve archivos y líneas cambiadas.
 */

export type FileStatus = "added" | "deleted" | "modified" | "renamed";

export interface Hunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  /** Números de línea (1-based) añadidos en el archivo nuevo. */
  addedLines: number[];
  /** Números de línea (1-based) eliminados del archivo anterior. */
  removedLines: number[];
}

export interface FileDiff {
  oldPath: string | null;
  newPath: string | null;
  status: FileStatus;
  binary: boolean;
  hunks: Hunk[];
}

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/** Quita comillas y escapes estilo C que git usa en rutas con caracteres especiales. */
export function unquotePath(raw: string): string {
  if (!raw.startsWith('"')) return raw;
  const body = raw.slice(1, -1);
  const bytes: number[] = [];
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]!;
    if (ch !== "\\") {
      bytes.push(...Buffer.from(ch, "utf8"));
      continue;
    }
    const next = body[++i]!;
    if (/[0-7]/.test(next)) {
      const oct = body.slice(i, i + 3);
      bytes.push(parseInt(oct, 8));
      i += 2;
    } else {
      const map: Record<string, string> = { n: "\n", t: "\t", '"': '"', "\\": "\\" };
      bytes.push(...Buffer.from(map[next] ?? next, "utf8"));
    }
  }
  return Buffer.from(bytes).toString("utf8");
}

function stripPrefix(path: string, prefix: "a/" | "b/"): string {
  const p = unquotePath(path);
  return p.startsWith(prefix) ? p.slice(prefix.length) : p;
}

export function parseUnifiedDiff(text: string): FileDiff[] {
  const files: FileDiff[] = [];
  const lines = text.split("\n");
  let file: FileDiff | null = null;
  let hunk: Hunk | null = null;
  let oldLine = 0;
  let newLine = 0;

  const flush = () => {
    if (file) files.push(file);
    file = null;
    hunk = null;
  };

  for (const line of lines) {
    if (line.startsWith("diff --git ")) {
      flush();
      file = { oldPath: null, newPath: null, status: "modified", binary: false, hunks: [] };
      // Las rutas definitivas llegan en ---/+++ o rename from/to; esto es un respaldo.
      const m = /^diff --git (".*?"|\S+) (".*?"|\S+)$/.exec(line);
      if (m) {
        file.oldPath = stripPrefix(m[1]!, "a/");
        file.newPath = stripPrefix(m[2]!, "b/");
      }
      continue;
    }
    if (!file) continue;
    const f: FileDiff = file;

    if (hunk === null) {
      if (line.startsWith("new file mode")) {
        f.status = "added";
        f.oldPath = null;
      } else if (line.startsWith("deleted file mode")) {
        f.status = "deleted";
        f.newPath = null;
      } else if (line.startsWith("rename from ")) {
        f.status = "renamed";
        f.oldPath = unquotePath(line.slice("rename from ".length));
      } else if (line.startsWith("rename to ")) {
        f.status = "renamed";
        f.newPath = unquotePath(line.slice("rename to ".length));
      } else if (line.startsWith("Binary files ")) {
        f.binary = true;
      } else if (line.startsWith("--- ")) {
        const p = line.slice(4);
        f.oldPath = p === "/dev/null" ? null : stripPrefix(p, "a/");
      } else if (line.startsWith("+++ ")) {
        const p = line.slice(4);
        f.newPath = p === "/dev/null" ? null : stripPrefix(p, "b/");
      }
    }

    const header = HUNK_HEADER.exec(line);
    if (header) {
      const h: Hunk = {
        oldStart: Number(header[1]),
        oldLines: header[2] === undefined ? 1 : Number(header[2]),
        newStart: Number(header[3]),
        newLines: header[4] === undefined ? 1 : Number(header[4]),
        addedLines: [],
        removedLines: [],
      };
      f.hunks.push(h);
      hunk = h;
      oldLine = h.oldStart;
      newLine = h.newStart;
      continue;
    }

    if (hunk === null) continue;
    const h: Hunk = hunk;
    if (line.startsWith("+")) {
      h.addedLines.push(newLine++);
    } else if (line.startsWith("-")) {
      h.removedLines.push(oldLine++);
    } else if (line.startsWith(" ")) {
      oldLine++;
      newLine++;
    }
    // "\ No newline at end of file" y líneas vacías finales se ignoran.
  }
  flush();
  return files;
}

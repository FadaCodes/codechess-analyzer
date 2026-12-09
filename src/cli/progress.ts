/**
 * Progreso del análisis en la terminal. Escribe en stderr para no mezclarse con el
 * reporte (pretty o JSON) en stdout.
 *
 * - Terminal interactiva: un spinner de una línea con la fase actual y el tiempo.
 * - Sin terminal (CI, redirecciones): solo una línea por movimiento evaluado con IA.
 */
import pc from "picocolors";
import type { AnalysisProgress } from "../analysis/analyze.js";
import { terminalSafe as safe } from "../report/terminal.js";

const FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const CLEAR_LINE = "\r\x1b[2K";

export interface ProgressStream {
  write(text: string): unknown;
  isTTY?: boolean;
  columns?: number;
}

export interface ProgressOptions {
  stream?: ProgressStream;
  env?: NodeJS.ProcessEnv;
  now?: () => number;
  /** Intervalo del spinner (inyectable en tests). */
  setInterval?: (fn: () => void, ms: number) => unknown;
  clearInterval?: (handle: unknown) => void;
  /** Limpiar la línea al recibir Ctrl+C (por defecto, sí en modo interactivo). */
  handleSignals?: boolean;
}

export interface Progress {
  readonly interactive: boolean;
  /** Fase libre, p. ej. "Leyendo los cambios de git…". */
  phase(text: string): void;
  handle(event: AnalysisProgress): void;
  /** Borra el spinner. Se puede llamar varias veces. */
  stop(): void;
}

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
}

export function isInteractiveStream(stream: ProgressStream, env: NodeJS.ProcessEnv): boolean {
  return Boolean(stream.isTTY) && !env.CI && env.TERM !== "dumb";
}

export function createProgress(opts: ProgressOptions = {}): Progress {
  const stream = opts.stream ?? process.stderr;
  const env = opts.env ?? process.env;
  const now = opts.now ?? Date.now;
  const startTimer = opts.setInterval ?? ((fn, ms) => setInterval(fn, ms).unref());
  const stopTimer = opts.clearInterval ?? ((h) => clearInterval(h as NodeJS.Timeout));
  const interactive = isInteractiveStream(stream, env);

  let text = "";
  /** Desde cuándo se cuenta el tiempo que se muestra (inicio de la IA del movimiento). */
  let since: number | null = null;
  let frame = 0;
  let timer: unknown = null;
  let drawn = false;
  let stopped = false;
  // Estado de la IA del movimiento actual.
  let prefix = "IA";
  let batchLabel = "";
  let model = "";

  const render = () => {
    if (!interactive || stopped || !text) return;
    const elapsed = since === null ? "" : pc.dim(` · ${formatDuration(now() - since)}`);
    // Algunas pseudo-terminales informan 0 columnas: se usa 80.
    const width = Math.max(20, (stream.columns || 80) - 1);
    // Sin color, el ancho visible es el del texto: se recorta para no partir la línea.
    const plain = `${FRAMES[frame % FRAMES.length]} ${text}`;
    const shown = plain.length > width - 12 ? `${plain.slice(0, width - 13)}…` : plain;
    stream.write(`${CLEAR_LINE}${pc.cyan(shown.slice(0, 1))}${shown.slice(1)}${elapsed}`);
    drawn = true;
    frame++;
  };

  const onSignal = () => {
    stop();
    process.exit(130);
  };

  const ensureTimer = () => {
    if (!interactive || timer !== null || stopped) return;
    timer = startTimer(render, 80);
    if (opts.handleSignals ?? true) process.once("SIGINT", onSignal);
  };

  const set = (next: string) => {
    text = next;
    ensureTimer();
    render();
  };

  /** Línea que queda en la salida (en los dos modos). */
  const persist = (line: string) => {
    if (interactive && drawn) stream.write(CLEAR_LINE);
    stream.write(`${line}\n`);
    drawn = false;
    render();
  };

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (timer !== null) stopTimer(timer);
    timer = null;
    if (opts.handleSignals ?? true) process.removeListener("SIGINT", onSignal);
    if (interactive && drawn) stream.write(CLEAR_LINE);
    drawn = false;
  };

  const handle = (e: AnalysisProgress) => {
    switch (e.type) {
      case "prepare":
        set("Preparando el análisis (jugadas, TypeScript y ESLint)…");
        return;
      case "move-start":
        since = null;
        set(e.total > 1 ? `Analizando movimiento ${e.index}/${e.total} · reglas, TypeScript y ESLint` : "Analizando los cambios · reglas, TypeScript y ESLint");
        return;
      case "ai-start":
        prefix = e.total > 1 ? `IA · movimiento ${e.index}/${e.total}` : "IA";
        model = safe(e.model);
        batchLabel = "";
        since = now();
        return;
      case "ai-batch": {
        batchLabel = e.batches > 1 ? ` · lote ${e.batch}/${e.batches}` : "";
        const retry =
          e.retry === "split"
            ? " · reintento en lotes más chicos"
            : e.retry === "variation"
              ? " · reintento con variación"
              : e.retry === "repeat"
                ? " · reintento tras un error de Ollama"
                : "";
        set(`${prefix}${batchLabel} · enviando ${e.plies} jugada(s) a ${model}${retry}`);
        return;
      }
      case "ai-call":
        if (e.event.type === "waiting") set(`${prefix}${batchLabel} · el modelo carga y lee el código`);
        else if (e.event.type === "generating") set(`${prefix}${batchLabel} · generando la evaluación · ${e.event.outputTokens} tokens`);
        else set(`${prefix}${batchLabel} · validando la respuesta`);
        return;
      case "ai-done": {
        const what = e.total > 1 ? `IA · movimiento ${e.index}/${e.total}` : "IA";
        since = null;
        // Sin texto, el spinner no vuelve a dibujar la fase anterior debajo de la línea final.
        text = "";
        if (e.error !== undefined) {
          persist(`${pc.red("✗")} ${what} sin evaluar (detalle al final)`);
        } else {
          const extra = [
            e.retries > 0 ? `${e.retries} petición(es) de reintento` : "",
            e.failed > 0 ? `${e.failed} jugada(s) sin evaluación de IA` : "",
          ].filter(Boolean);
          const mark = e.failed > 0 ? pc.yellow("!") : pc.green("✓");
          persist(`${mark} ${what} · ${e.plies - e.failed} jugada(s) evaluada(s) en ${formatDuration(e.ms)}${extra.length ? ` · ${extra.join(" · ")}` : ""}`);
        }
        return;
      }
    }
  };

  return {
    interactive,
    phase: (t) => set(t),
    handle,
    stop,
  };
}

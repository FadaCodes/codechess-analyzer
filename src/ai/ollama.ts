/**
 * Proveedor local con Ollama (ADR-009): gratis, sin conexión a internet y sin que
 * el código salga del equipo. API: POST /api/chat con `format` = JSON Schema.
 * Referencia: https://docs.ollama.com/api/chat y /capabilities/structured-outputs
 */
import { z } from "zod";
import { type AiMoveInput, renderUserPrompt } from "./context.js";
import { SYSTEM_PROMPT } from "./prompt.js";
import { type AiCallHooks, AiError, type AiMoveResult, type AiProvider } from "./provider.js";
import { AiResponseSchema } from "./schema.js";

export const DEFAULT_OLLAMA_HOST = "http://127.0.0.1:11434";

export interface OllamaOptions {
  model: string;
  /** Por defecto: OLLAMA_HOST o http://127.0.0.1:11434. */
  host?: string;
  /** Ventana de contexto. El valor por defecto de Ollama es chico y cortaría el prompt. */
  numCtx: number;
  /** Jugadas por petición (ai.ollama.batchSize). */
  batchSize?: number;
  /** La generación local es lenta: por defecto, 10 minutos (ai.ollama.timeoutMinutes). */
  timeoutMs?: number;
  /** Inyectable para tests. */
  fetchImpl?: typeof fetch;
}

/** Tope del cuerpo de la respuesta de Ollama: la salida pedida es de unos pocos KB. */
export const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;

/**
 * Lee el cuerpo línea a línea (NDJSON) sin pasar de `max` bytes: un servidor que no
 * termina no agota la memoria. Un cuerpo de un solo JSON es una sola línea.
 */
async function readLines(res: Response, max: number, onLine: (line: string) => void): Promise<void> {
  if (!res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let pending = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new AiError("invalid-output", `La respuesta de Ollama superó ${max / 1024 / 1024} MB; se descartó.`);
    }
    pending += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = pending.indexOf("\n")) >= 0) {
      const line = pending.slice(0, nl).trim();
      pending = pending.slice(nl + 1);
      if (line) onLine(line);
    }
  }
  const last = (pending + decoder.decode()).trim();
  if (last) onLine(last);
}

/** Código de error de bajo nivel de `fetch` (undici lo deja en `cause`). */
function errorCode(err: unknown): string | undefined {
  const e = err as { code?: unknown; cause?: { code?: unknown } } | null;
  const code = e?.cause?.code ?? e?.code;
  return typeof code === "string" ? code : undefined;
}

/** Traduce un fallo de red o de tiempo a un mensaje que dice qué pasó y qué hacer. */
export function networkError(err: unknown, host: string, timeoutMs: number): AiError {
  if (err instanceof AiError) return err;
  const slow =
    "prueba un modelo más chico (npx @fadacode/codechess-analyzer ai doctor) o lotes más chicos (ai.ollama.batchSize en codechess.config.json).";
  if (err instanceof Error && err.name === "TimeoutError") {
    return new AiError(
      "timeout",
      `El modelo tardó más de ${Math.round(timeoutMs / 60_000)} minutos en responder. Sube ai.ollama.timeoutMinutes en codechess.config.json, o ${slow}`,
    );
  }
  const code = errorCode(err);
  switch (code) {
    case "ECONNREFUSED":
      return new AiError("network", `Ollama no está corriendo en ${host}. Ábrelo o ejecuta \`ollama serve\`.`);
    case "ENOTFOUND":
    case "EAI_AGAIN":
      return new AiError("network", `No se encontró el host de Ollama ${host}. Revisa OLLAMA_HOST o ai.ollama.host.`);
    case "UND_ERR_CONNECT_TIMEOUT":
    case "ETIMEDOUT":
    case "EHOSTUNREACH":
      return new AiError("network", `${host} no respondió a la conexión. ¿Está encendido ese equipo y Ollama abierto?`);
    case "UND_ERR_HEADERS_TIMEOUT":
      return new AiError("timeout", `El modelo tardó más de 5 minutos en empezar a responder (este límite no se configura); ${slow}`);
    case "UND_ERR_BODY_TIMEOUT":
      return new AiError("timeout", `El modelo dejó de enviar datos durante más de 5 minutos; ${slow}`);
    case "ECONNRESET":
    case "UND_ERR_SOCKET":
      return new AiError(
        "network",
        "Ollama cerró la conexión a mitad de la respuesta (a veces por falta de memoria); prueba un modelo más chico.",
      );
    default:
      return new AiError(
        "network",
        `No se pudo conectar con Ollama en ${host}${code ? ` (${code})` : ""}. ¿Está corriendo? Ábrelo o ejecuta \`ollama serve\`.`,
      );
  }
}

/** Acepta "127.0.0.1:11434", "http://host:port" o vacío. */
export function normalizeOllamaHost(host: string | undefined): string {
  const h = (host ?? "").trim() || DEFAULT_OLLAMA_HOST;
  return (/^https?:\/\//.test(h) ? h : `http://${h}`).replace(/\/+$/, "");
}

interface OllamaChatResponse {
  error?: string;
  done?: boolean;
  message?: { content?: string };
  done_reason?: string;
  prompt_eval_count?: number;
  eval_count?: number;
}

export class OllamaProvider implements AiProvider {
  readonly name = "ollama";
  readonly billing = "local" as const;
  readonly model: string;
  readonly maxPliesPerRequest: number | undefined;
  private readonly host: string;
  private readonly numCtx: number;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: OllamaOptions) {
    this.model = opts.model;
    this.host = normalizeOllamaHost(opts.host ?? process.env.OLLAMA_HOST);
    this.numCtx = opts.numCtx;
    this.maxPliesPerRequest = opts.batchSize;
    this.timeoutMs = opts.timeoutMs ?? 10 * 60_000;
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  buildRequest(input: AiMoveInput, attempt = 0): Record<string, unknown> {
    const schema = z.toJSONSchema(AiResponseSchema);
    return {
      model: this.model,
      // Con streaming llegan datos apenas el modelo empieza a escribir: se puede mostrar el
      // progreso y no se agota la espera de cabeceras de fetch (5 minutos).
      stream: true,
      format: schema,
      // Temperatura 0 para respuestas estables; en un reintento se varía para no repetir el
      // mismo fallo.
      options: { num_ctx: this.numCtx, temperature: attempt === 0 ? 0 : 0.3, ...(attempt === 0 ? {} : { seed: attempt }) },
      messages: [
        {
          role: "system",
          // La documentación de Ollama recomienda incluir también el schema como texto.
          content: `${SYSTEM_PROMPT}\n\nResponde únicamente con un objeto JSON que cumpla este JSON Schema:\n${JSON.stringify(schema)}`,
        },
        { role: "user", content: renderUserPrompt(input) },
      ],
    };
  }

  async evaluateMove(input: AiMoveInput, hooks: AiCallHooks = {}): Promise<AiMoveResult> {
    const emit = hooks.onProgress ?? (() => {});
    emit({ type: "waiting" });
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.host}/api/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(this.buildRequest(input, hooks.attempt ?? 0)),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw networkError(err, this.host, this.timeoutMs);
    }

    let content = "";
    let outputTokens = 0;
    let last: OllamaChatResponse = {};
    let raw = "";
    let streamError: string | undefined;
    try {
      await readLines(res, MAX_RESPONSE_BYTES, (line) => {
        raw ||= line;
        let chunk: OllamaChatResponse;
        try {
          chunk = JSON.parse(line) as OllamaChatResponse;
        } catch {
          return; // una línea que no es JSON se informa más abajo si no llega nada útil
        }
        if (chunk.error) streamError ??= chunk.error;
        const piece = chunk.message?.content;
        if (piece) {
          content += piece;
          outputTokens++;
          if (res.ok) emit({ type: "generating", outputTokens });
        }
        last = { ...last, ...chunk };
      });
    } catch (err) {
      throw networkError(err, this.host, this.timeoutMs);
    }

    if (!res.ok || (streamError && !content)) {
      const detail = streamError ?? raw.slice(0, 200);
      if (res.status === 404 || /not found|pull/i.test(detail)) {
        throw new AiError("not-found", `El modelo "${this.model}" no está descargado. Ejecuta: ollama pull ${this.model}`);
      }
      throw new AiError("api", `Ollama respondió ${res.status}: ${detail}`);
    }
    if (streamError) throw new AiError("api", `Ollama informó un error a mitad de la respuesta: ${streamError}`);
    emit({ type: "validating" });
    if (last.done_reason === "length") {
      throw new AiError("truncated", `La respuesta se cortó: aumenta ai.ollama.numCtx (hoy ${this.numCtx}) o reduce ai.ollama.batchSize.`);
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(content);
    } catch {
      throw new AiError("invalid-output", "El modelo local no devolvió JSON válido.");
    }
    const parsed = AiResponseSchema.safeParse(parsedJson);
    if (!parsed.success) {
      throw new AiError("invalid-output", "La respuesta del modelo local no cumple el formato esperado; prueba un modelo más grande.");
    }
    return {
      response: parsed.data,
      usage: { input: last.prompt_eval_count ?? 0, output: last.eval_count ?? 0 },
    };
  }
}

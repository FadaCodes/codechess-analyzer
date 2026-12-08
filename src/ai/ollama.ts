/**
 * Proveedor local con Ollama (ADR-009): gratis, sin conexión a internet y sin que
 * el código salga del equipo. API: POST /api/chat con `format` = JSON Schema.
 * Referencia: https://docs.ollama.com/api/chat y /capabilities/structured-outputs
 */
import { z } from "zod";
import { type AiMoveInput, renderUserPrompt } from "./context.js";
import { SYSTEM_PROMPT } from "./prompt.js";
import { AiError, type AiMoveResult, type AiProvider } from "./provider.js";
import { AiResponseSchema } from "./schema.js";

export const DEFAULT_OLLAMA_HOST = "http://127.0.0.1:11434";

export interface OllamaOptions {
  model: string;
  /** Por defecto: OLLAMA_HOST o http://127.0.0.1:11434. */
  host?: string;
  /** Ventana de contexto. El valor por defecto de Ollama es chico y cortaría el prompt. */
  numCtx: number;
  /** La generación local es lenta: por defecto, 10 minutos. */
  timeoutMs?: number;
  /** Inyectable para tests. */
  fetchImpl?: typeof fetch;
}

/** Tope del cuerpo de la respuesta de Ollama: la salida pedida es de unos pocos KB. */
export const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;

/** Lee el cuerpo sin pasar de `max` bytes: un servidor que no termina no agota la memoria. */
async function readCapped(res: Response, max: number): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new AiError("invalid-output", `La respuesta de Ollama superó ${max / 1024 / 1024} MB; se descartó.`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Acepta "127.0.0.1:11434", "http://host:port" o vacío. */
export function normalizeOllamaHost(host: string | undefined): string {
  const h = (host ?? "").trim() || DEFAULT_OLLAMA_HOST;
  return (/^https?:\/\//.test(h) ? h : `http://${h}`).replace(/\/+$/, "");
}

interface OllamaChatResponse {
  message?: { content?: string };
  done_reason?: string;
  prompt_eval_count?: number;
  eval_count?: number;
  error?: string;
}

export class OllamaProvider implements AiProvider {
  readonly name = "ollama";
  readonly billing = "local" as const;
  readonly model: string;
  private readonly host: string;
  private readonly numCtx: number;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: OllamaOptions) {
    this.model = opts.model;
    this.host = normalizeOllamaHost(opts.host ?? process.env.OLLAMA_HOST);
    this.numCtx = opts.numCtx;
    this.timeoutMs = opts.timeoutMs ?? 10 * 60_000;
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  buildRequest(input: AiMoveInput): Record<string, unknown> {
    const schema = z.toJSONSchema(AiResponseSchema);
    return {
      model: this.model,
      stream: false,
      format: schema,
      options: { num_ctx: this.numCtx, temperature: 0 },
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

  async evaluateMove(input: AiMoveInput): Promise<AiMoveResult> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.host}/api/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(this.buildRequest(input)),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      if (err instanceof Error && err.name === "TimeoutError") {
        throw new AiError("network", `Ollama tardó más de ${Math.round(this.timeoutMs / 60_000)} minutos; prueba un modelo más chico.`);
      }
      throw new AiError(
        "network",
        `No se pudo conectar con Ollama en ${this.host}. ¿Está corriendo? Ábrelo o ejecuta \`ollama serve\`.`,
      );
    }

    const text = await readCapped(res, MAX_RESPONSE_BYTES);
    let data: OllamaChatResponse = {};
    try {
      data = JSON.parse(text) as OllamaChatResponse;
    } catch {
      /* el cuerpo no es JSON: se informa más abajo */
    }

    if (!res.ok) {
      const detail = data.error ?? text.slice(0, 200);
      if (res.status === 404 || /not found|pull/i.test(detail)) {
        throw new AiError("not-found", `El modelo "${this.model}" no está descargado. Ejecuta: ollama pull ${this.model}`);
      }
      throw new AiError("api", `Ollama respondió ${res.status}: ${detail}`);
    }
    if (data.done_reason === "length") {
      throw new AiError("truncated", `La respuesta se cortó: aumenta ai.ollama.numCtx (hoy ${this.numCtx}) o reduce ai.maxInputTokens.`);
    }

    let content: unknown;
    try {
      content = JSON.parse(data.message?.content ?? "");
    } catch {
      throw new AiError("invalid-output", "El modelo local no devolvió JSON válido.");
    }
    const parsed = AiResponseSchema.safeParse(content);
    if (!parsed.success) {
      throw new AiError("invalid-output", "La respuesta del modelo local no cumple el formato esperado; prueba un modelo más grande.");
    }
    return {
      response: parsed.data,
      usage: { input: data.prompt_eval_count ?? 0, output: data.eval_count ?? 0 },
    };
  }
}

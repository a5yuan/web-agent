import { Injectable, Logger } from '@nestjs/common';

export interface ToolSchema {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_call_id?: string;
  tool_calls?: ToolCall[];
}

export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface ChatResult {
  content: string;
  toolCalls: ToolCall[];
  usage: { prompt: number; completion: number; cached: number };
  model: string;
  latencyMs: number;
}

/**
 * OpenAI 兼容的模型客户端。默认指向本地 magpie 网关（127.0.0.1:3425），
 * 换云端只需改 MODEL_BASE_URL / MODEL_API_KEY。
 */
@Injectable()
export class ModelClient {
  private readonly logger = new Logger(ModelClient.name);
  private readonly baseUrl = (process.env.MODEL_BASE_URL ?? 'http://127.0.0.1:3425/v1').replace(/\/$/, '');
  private readonly apiKey = process.env.MODEL_API_KEY ?? '';
  private readonly model = process.env.MODEL_NAME ?? 'auto/deepseek-v4.1-flash';
  private readonly timeoutMs = Number(process.env.MODEL_TIMEOUT_MS ?? 60_000);

  /** 超时/中断重试一次：模型网关偶尔会卡住，单次抖动不该让整个任务崩掉。 */
  async chat(messages: ChatMessage[], tools: ToolSchema[], temperature = 0.2): Promise<ChatResult> {
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        return await this.request(messages, tools, temperature);
      } catch (err) {
        lastError = err;
        this.logger.warn(`model call failed (attempt ${attempt + 1}): ${describe(err)}`);
        if (attempt === 0) await new Promise((r) => setTimeout(r, 800));
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  private async request(messages: ChatMessage[], tools: ToolSchema[], temperature: number): Promise<ChatResult> {
    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'content-type': 'application/json',
          ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: this.model,
          messages,
          temperature,
          tools: tools.map((t) => ({
            type: 'function',
            function: { name: t.name, description: t.description, parameters: t.parameters },
          })),
          tool_choice: 'auto',
        }),
      });

      if (!res.ok) {
        throw new Error(`model http ${res.status}: ${(await res.text()).slice(0, 300)}`);
      }
      const body: any = await res.json();
      const message = body.choices?.[0]?.message ?? {};
      return {
        content: message.content ?? '',
        toolCalls: message.tool_calls ?? [],
        usage: {
          prompt: body.usage?.prompt_tokens ?? 0,
          completion: body.usage?.completion_tokens ?? 0,
          cached: body.usage?.prompt_tokens_details?.cached_tokens ?? 0,
        },
        model: body.model ?? this.model,
        latencyMs: Date.now() - started,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}

function describe(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const firstLine = err.message.split(String.fromCharCode(10))[0];
  return `${err.name}: ${firstLine}`;
}

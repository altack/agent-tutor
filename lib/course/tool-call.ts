/**
 * Helpers every builder pass that calls the model shares: one structured
 * result from a tool call, and a bounded-concurrency map.
 */
import Anthropic from "@anthropic-ai/sdk";

const anthropic = new Anthropic();

/** Tokens spent through callTool in this process, by model: the build reports it. */
const spent = new Map<string, { calls: number; input: number; cacheRead: number; cacheWrite: number; output: number }>();

function record(model: string, usage: Anthropic.Usage): void {
  const u = spent.get(model) ?? { calls: 0, input: 0, cacheRead: 0, cacheWrite: 0, output: 0 };
  u.calls++;
  u.input += usage.input_tokens;
  u.cacheRead += usage.cache_read_input_tokens ?? 0;
  u.cacheWrite += usage.cache_creation_input_tokens ?? 0;
  u.output += usage.output_tokens;
  spent.set(model, u);
}

/**
 * USD per million tokens, input and output; cache reads 0.1x input, writes
 * 1.25x (Opus and Sonnet 5.5 read cache at 0.05x, so this errs high). Opus
 * 5.5's list price is used for any model not named here.
 */
const PRICES: Record<string, [number, number]> = { "claude-opus-5-5": [4, 20], "claude-sonnet-5-5": [2, 10] };

/** One line on what callTool has spent since the process started. */
export function spendSummary(): string {
  let usd = 0;
  let calls = 0;
  let input = 0;
  let output = 0;
  for (const [model, u] of spent) {
    const [pin, pout] = PRICES[model] ?? [4, 20];
    usd += (u.input * pin + u.cacheRead * pin * 0.1 + u.cacheWrite * pin * 1.25 + u.output * pout) / 1e6;
    calls += u.calls;
    input += u.input + u.cacheRead + u.cacheWrite;
    output += u.output;
  }
  return `${calls} call(s), ${Math.round(input / 1000)}k in, ${Math.round(output / 1000)}k out, about $${usd.toFixed(2)}`;
}

/**
 * One result, taken from a tool call the model is asked for.
 *
 * Opus 5.5 rejects a forced `tool_choice` with a 400, and its thinking is
 * always on, so the call is steered by the prompt and checked here. A model
 * that answers in prose gets one reminder, appended after its turn: the
 * history stays exactly as it was sent, which preserved thinking requires.
 * Streamed, because output limits sized for thinking plus the result are past
 * what the SDK allows a plain request.
 */
export async function callTool(req: {
  model: string;
  maxTokens: number;
  system: string;
  tool: Anthropic.Tool;
  /** Text, or content blocks when the model must see a picture. */
  prompt: string | Anthropic.ContentBlockParam[];
}): Promise<Record<string, unknown>> {
  const name = req.tool.name;
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: req.prompt }];
  for (let attempt = 0; attempt < 2; attempt++) {
    const message = await anthropic.messages
      .stream({
        model: req.model,
        max_tokens: req.maxTokens,
        // Cached: the passes that run per lesson send the same system prompt
        // every time, and the widget pass's carries the recipes.
        system: [
          {
            type: "text",
            text: `${req.system}\n\nDeliver the result by calling ${name}. Prose outside it is not read.`,
            cache_control: { type: "ephemeral" },
          },
        ],
        tools: [req.tool],
        messages,
      })
      .finalMessage();
    record(req.model, message.usage);
    if (message.stop_reason === "refusal") throw new Error(`builder: the model declined ${name}`);
    if (message.stop_reason === "max_tokens") {
      throw new Error(`builder ran out of output tokens before finishing ${name}`);
    }
    const block = message.content.find(
      (b): b is Anthropic.ToolUseBlock => b.type === "tool_use" && b.name === name,
    );
    if (block) return block.input as Record<string, unknown>;
    messages.push(
      { role: "assistant", content: message.content },
      { role: "user", content: `Call ${name} now, with the whole result in it.` },
    );
  }
  throw new Error(`builder: the model did not call ${name}`);
}

/** Bounded-concurrency map. The API is happy to be asked 30 things at once; our bill is not. */
export async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (cursor < items.length) {
        const i = cursor++;
        out[i] = await fn(items[i]!, i);
      }
    }),
  );
  return out;
}

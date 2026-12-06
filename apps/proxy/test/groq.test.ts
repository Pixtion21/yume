import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GroqLlm } from "../src/llm/groq";

/** A fetch stand-in that streams the given SSE text, split into awkward pieces. */
function fakeFetch(sse: string, status = 200, capture?: { body?: any; headers?: any }): typeof fetch {
  return (async (_url: any, init: any) => {
    if (capture) {
      capture.body = JSON.parse(init.body);
      capture.headers = init.headers;
    }
    const bytes = new TextEncoder().encode(sse);
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.subarray(i, i + 7));
        c.close();
      },
    });
    return new Response(status === 200 ? stream : "rate limit body", { status });
  }) as typeof fetch;
}

const event = (obj: unknown) => `data: ${JSON.stringify(obj)}\r\n\r\n`;
const cfg = { apiKey: "gsk_test", model: "llama-3.3-70b-versatile", maxTokens: 512, temperature: 0.8, systemPrompt: "SYS" };

describe("GroqLlm", () => {
  it("streams text deltas, maps finish reason and usage", async () => {
    const sse =
      event({ model: "llama-3.3-70b-versatile", choices: [{ delta: { role: "assistant", content: "" } }] }) +
      event({ choices: [{ delta: { content: "Mm, hello " } }] }) +
      event({ choices: [{ delta: { content: "there..." }, finish_reason: "stop" }] }) +
      event({ choices: [], usage: { prompt_tokens: 120, completion_tokens: 6 } }) +
      "data: [DONE]\n\n";
    const capture: { body?: any; headers?: any } = {};
    const llm = new GroqLlm({ ...cfg, fetch: fakeFetch(sse, 200, capture) });
    const deltas: string[] = [];
    const result = await llm.start({ history: [], text: "hi" }, (d) => deltas.push(d)).done;

    assert.equal(deltas.join(""), "Mm, hello there...");
    assert.equal(result.stopReason, "end_turn");
    assert.equal(result.model, "llama-3.3-70b-versatile");
    assert.equal(result.usage.inputTokens, 120);
    assert.equal(result.usage.outputTokens, 6);

    assert.equal(capture.headers.authorization, "Bearer gsk_test");
    assert.equal(capture.body.stream, true);
    assert.deepEqual(capture.body.messages, [
      { role: "system", content: "SYS" },
      { role: "user", content: "hi" },
    ]);
  });

  it("maps finish_reason length to max_tokens", async () => {
    const sse = event({ choices: [{ delta: { content: "a" }, finish_reason: "length" }] }) + "data: [DONE]\n\n";
    const r = await new GroqLlm({ ...cfg, fetch: fakeFetch(sse) }).start({ history: [], text: "x" }, () => {}).done;
    assert.equal(r.stopReason, "max_tokens");
  });

  it("rejects on HTTP errors, flagging rate limits", async () => {
    const llm = new GroqLlm({ ...cfg, fetch: fakeFetch("", 429) });
    await assert.rejects(llm.start({ history: [], text: "x" }, () => {}).done, /429 \(rate limited\)/);
  });

  it("rejects on an in-stream error event", async () => {
    const sse = event({ choices: [{ delta: { content: "a" } }] }) + event({ error: { message: "overloaded" } });
    const llm = new GroqLlm({ ...cfg, fetch: fakeFetch(sse) });
    await assert.rejects(llm.start({ history: [], text: "x" }, () => {}).done, /overloaded/);
  });
});

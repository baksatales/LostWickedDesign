import { afterEach, describe, expect, it, vi } from "vitest";
import { beaReply } from "../src/routes/bea-chat";

const reply = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
afterEach(() => { vi.unstubAllEnvs(); });

describe("Bea's AI service", () => {
  it("uses Claude when ANTHROPIC_API_KEY is set, with the catalogue prompt cached", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key"); vi.stubEnv("BEA_MODEL", "");
    const fetcher = vi.fn((_url: string, _init?: RequestInit) => reply({ content: [{ type: "text", text: " Try the socks. " }] }));
    const text = await beaReply("SYSTEM", [{ role: "user", content: "hi" }], fetcher as unknown as typeof fetch);
    expect(text).toBe("Try the socks.");
    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect((init!.headers as Record<string, string>)["x-api-key"]).toBe("test-key");
    const body = JSON.parse(String(init!.body));
    expect(body.model).toBe("claude-haiku-5-5");
    expect(body.system[0]).toMatchObject({ text: "SYSTEM", cache_control: { type: "ephemeral" } });
    expect(body.messages).toEqual([{ role: "user", content: "hi" }]);
  });
  it("falls back to a local Ollama without a key, and reports a refused call", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const fetcher = vi.fn((url: string) => url.includes("/api/chat") ? reply({ message: { content: "Hello" } }) : reply({}, 500));
    expect(await beaReply("S", [{ role: "user", content: "hi" }], fetcher as unknown as typeof fetch)).toBe("Hello");
    vi.stubEnv("ANTHROPIC_API_KEY", "k");
    await expect(beaReply("S", [{ role: "user", content: "hi" }], (() => reply({ error: "bad" }, 401)) as unknown as typeof fetch)).rejects.toThrow("anthropic 401");
  });
});

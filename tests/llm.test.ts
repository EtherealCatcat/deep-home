import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.js";
import { callLLM, getLastLLMFailure, LLMError, resolveEffectiveMaxTokens, THINKING_MAX_TOKENS_CAP, THINKING_TOKEN_HEADROOM } from "../src/llm.js";
import { providerSnapshot, resetProviderHealth } from "../src/provider.js";
import { noteWake, resetWakeForTest } from "../src/wake.js";

const config = structuredClone(DEFAULT_CONFIG);
config.model.apiKey = "sk-test";

function completion(content: string): Response {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content }, finish_reason: "stop" }],
      usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

function networkFailure(code = "ENOTFOUND", message = "getaddrinfo ENOTFOUND example.com"): TypeError {
  const cause = Object.assign(new Error(message), { code });
  return new TypeError("fetch failed", { cause });
}

/** 假定时器下把重试等待全部跑完，再取结果（失败时返回错误对象）。 */
async function settle<T>(promise: Promise<T>): Promise<T | unknown> {
  const settled = promise.catch((error: unknown) => error);
  await vi.runAllTimersAsync();
  return settled;
}

beforeEach(() => {
  vi.useFakeTimers();
  resetProviderHealth();
  resetWakeForTest();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resetWakeForTest();
});

describe("callLLM 失败分类与重试", () => {
  it("网络错误第一次失败后重试成功", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(networkFailure())
      .mockResolvedValueOnce(completion("在呢。"));
    vi.stubGlobal("fetch", fetchMock);

    const result = (await settle(
      callLLM(config, [{ role: "user", content: "在吗" }]),
    )) as { content: string };

    expect(result.content).toBe("在呢。");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("持续断网时保留 cause 里的 code 并重试到上限", async () => {
    const fetchMock = vi.fn().mockRejectedValue(networkFailure("ECONNREFUSED", "connect ECONNREFUSED"));
    vi.stubGlobal("fetch", fetchMock);

    const error = (await settle(callLLM(config, [{ role: "user", content: "在吗" }]))) as LLMError;

    expect(error).toBeInstanceOf(LLMError);
    expect(error.kind).toBe("network");
    expect(error.code).toBe("ECONNREFUSED");
    expect(error.attempts).toBe(5);
    expect(error.message).toContain("网络没连上");
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(getLastLLMFailure()?.code).toBe("ECONNREFUSED");
    expect(getLastLLMFailure()?.attempts).toBe(5);
  });

  it("401 不重试，分类为 auth 并记录调试信息", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: "Authentication Fails" } }), { status: 401 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const error = (await settle(callLLM(config, [{ role: "user", content: "在吗" }]))) as LLMError;

    expect(error).toBeInstanceOf(LLMError);
    expect(error.kind).toBe("auth");
    expect(error.status).toBe(401);
    expect(error.attempts).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getLastLLMFailure()?.kind).toBe("auth");
    expect(getLastLLMFailure()?.code).toBe("HTTP_401");
  });

  it("超时直接失败，不反复等", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValue(new DOMException("The operation was aborted due to timeout", "TimeoutError"));
    vi.stubGlobal("fetch", fetchMock);

    const error = (await settle(callLLM(config, [{ role: "user", content: "在吗" }]))) as LLMError;

    expect(error.kind).toBe("timeout");
    expect(error.code).toBe("TIMEOUT");
    expect(error.attempts).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(error.message).toBe("模型响应超时。");
  });
});

describe("callLLM 供应商健康", () => {
  it("429 不重试，并记录 Retry-After", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ error: { message: "rate limited" } }), {
        status: 429,
        headers: { "retry-after": "120" },
      }));
    vi.stubGlobal("fetch", fetchMock);

    const error = (await settle(callLLM(config, [{ role: "user", content: "在吗" }]))) as LLMError;
    expect(error.kind).toBe("rate");
    expect(error.retryAfterMs).toBe(120_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("400 分类为配置问题且不重试", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: "model not found" } }), { status: 400 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const error = (await settle(callLLM(config, [{ role: "user", content: "在吗" }]))) as LLMError;
    expect(error.kind).toBe("config");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("attempts 选项限制重试次数", async () => {
    const fetchMock = vi.fn().mockRejectedValue(networkFailure());
    vi.stubGlobal("fetch", fetchMock);

    const error = (await settle(
      callLLM(config, [{ role: "user", content: "在吗" }], { attempts: 2 }),
    )) as LLMError;
    expect(error.attempts).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("熔断时直接拒绝且不请求网络，force 可以绕过", async () => {
    const { noteProviderFailure } = await import("../src/provider.js");
    for (let index = 0; index < 3; index += 1) {
      noteProviderFailure({ kind: "server", message: "down", at: Date.now(), attempts: 1 });
    }
    const fetchMock = vi.fn().mockResolvedValue(completion("在呢。"));
    vi.stubGlobal("fetch", fetchMock);

    const error = (await settle(callLLM(config, [{ role: "user", content: "在吗" }]))) as LLMError;
    expect(error.code).toBe("CIRCUIT_OPEN");
    expect(fetchMock).not.toHaveBeenCalled();

    const forced = (await settle(
      callLLM(config, [{ role: "user", content: "在吗" }], { force: true, attempts: 1 }),
    )) as { content: string };
    expect(forced.content).toBe("在呢。");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("sleep interruption", () => {
  it("classifies a wake abort as sleep and keeps the provider healthy", async () => {
    const fetchMock = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const promise = callLLM(config, [{ role: "user", content: "在吗" }]);
    await vi.advanceTimersByTimeAsync(10);
    noteWake();

    const error = (await promise.catch((item: unknown) => item)) as LLMError;
    expect(error).toBeInstanceOf(LLMError);
    expect(error.kind).toBe("sleep");
    expect(error.code).toBe("SLEPT");
    expect(providerSnapshot().state).toBe("ok");
    expect(providerSnapshot().consecutiveFailures).toBe(0);
    expect(getLastLLMFailure()?.kind).toBe("sleep");
  });

  it("preserves auth/config/rate failure kinds when provider gate blocks subsequent calls", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("bad key", { status: 401 })));
    await expect(callLLM(config, [{ role: "user", content: "hi" }], { attempts: 1 })).rejects.toMatchObject({
      kind: "auth",
    });

    const blockedAuth = (await callLLM(config, [{ role: "user", content: "hi" }], { attempts: 1 }).catch(
      (e: unknown) => e,
    )) as LLMError;
    expect(blockedAuth.kind).toBe("auth");
    expect(blockedAuth.code).toBe("PROVIDER_AUTH");
    expect(blockedAuth.attempts).toBe(0);

    resetProviderHealth();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("bad model", { status: 400 })));
    await expect(callLLM(config, [{ role: "user", content: "hi" }], { attempts: 1 })).rejects.toMatchObject({
      kind: "config",
    });

    const blockedConfig = (await callLLM(config, [{ role: "user", content: "hi" }], { attempts: 1 }).catch(
      (e: unknown) => e,
    )) as LLMError;
    expect(blockedConfig.kind).toBe("config");
    expect(blockedConfig.code).toBe("PROVIDER_CONFIG");

    resetProviderHealth();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("rate", { status: 429, headers: { "retry-after": "60" } })),
    );
    await expect(callLLM(config, [{ role: "user", content: "hi" }], { attempts: 1 })).rejects.toMatchObject({
      kind: "rate",
    });

    const blockedRate = (await callLLM(config, [{ role: "user", content: "hi" }], { attempts: 1 }).catch(
      (e: unknown) => e,
    )) as LLMError;
    expect(blockedRate.kind).toBe("rate");
    expect(blockedRate.code).toBe("PROVIDER_RATE");
  });
});

describe("thinking toggle & max_tokens headroom", () => {
  it("caps effective max_tokens at THINKING_MAX_TOKENS_CAP when thinking is enabled", () => {
    expect(resolveEffectiveMaxTokens(320, true)).toBe(320 + THINKING_TOKEN_HEADROOM);
    expect(resolveEffectiveMaxTokens(7000, true)).toBe(THINKING_MAX_TOKENS_CAP);
    expect(resolveEffectiveMaxTokens(320, false)).toBe(320);
  });

  it("handles thinking override and headroom for deepseek", async () => {
    const cfg = structuredClone(config);
    cfg.model.provider = "deepseek";
    cfg.model.thinking = true;

    const fetchMock = vi.fn(async () => completion("ok"));
    vi.stubGlobal("fetch", fetchMock);

    await callLLM(cfg, [{ role: "user", content: "hi" }], { maxTokens: 320 });
    const bodyWithThinking = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as Record<string, unknown>;
    expect(bodyWithThinking.thinking).toBeUndefined();
    expect(bodyWithThinking.max_tokens).toBe(320 + THINKING_TOKEN_HEADROOM);

    await callLLM(cfg, [{ role: "user", content: "hi" }], { maxTokens: 320, thinking: false });
    const bodyWithoutThinking = JSON.parse(String(fetchMock.mock.calls[1][1]?.body)) as Record<string, unknown>;
    expect(bodyWithoutThinking.thinking).toEqual({ type: "disabled" });
    expect(bodyWithoutThinking.max_tokens).toBe(320);
  });

  it("applies headroom without sending body.thinking for non-deepseek providers", async () => {
    const cfg = structuredClone(config);
    cfg.model.provider = "openai";
    cfg.model.thinking = true;

    const fetchMock = vi.fn(async () => completion("ok"));
    vi.stubGlobal("fetch", fetchMock);

    await callLLM(cfg, [{ role: "user", content: "hi" }], { maxTokens: 320 });
    const bodyWithThinking = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as Record<string, unknown>;
    expect("thinking" in bodyWithThinking).toBe(false);
    expect(bodyWithThinking.max_tokens).toBe(320 + THINKING_TOKEN_HEADROOM);

    await callLLM(cfg, [{ role: "user", content: "hi" }], { maxTokens: 320, thinking: false });
    const bodyWithoutThinking = JSON.parse(String(fetchMock.mock.calls[1][1]?.body)) as Record<string, unknown>;
    expect("thinking" in bodyWithoutThinking).toBe(false);
    expect(bodyWithoutThinking.max_tokens).toBe(320);
  });
});

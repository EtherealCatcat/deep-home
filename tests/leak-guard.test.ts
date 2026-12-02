import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.js";
import { sanitizeModelLeaks, stripModelLeaks } from "../src/leakGuard.js";
import { parseReply } from "../src/reply.js";

const config = structuredClone(DEFAULT_CONFIG);

describe("leakGuard sanitizeModelLeaks", () => {
  it("strips real-world trailing <invoke name=\"think\"> leak completely and yields 1 clean bubble", () => {
    const raw = [
      "不辣还叫麻辣拌，那你就是点了份拌。行，养生。",
      '<invoke name="think">',
      '<parameter name="thought" string="true">他今天心情不错的样子，一句句回得挺快。我这会儿也不困，挺好。</parameter>',
      "</invoke>",
    ].join("\n");

    const res = sanitizeModelLeaks(raw);
    expect(res.leaked).toBe(true);
    expect(res.kinds).toContain("xml_tool_call");
    expect(res.text).toBe("不辣还叫麻辣拌，那你就是点了份拌。行，养生。");

    const parsed = parseReply(raw, config);
    expect(parsed.silent).toBe(false);
    expect(parsed.bubbles).toHaveLength(1);
    expect(parsed.bubbles[0]?.kind).toBe("text");
    expect(parsed.bubbles[0]?.text).toBe("不辣还叫麻辣拌，那你就是点了份拌。行，养生。");
  });

  it("strips <think>, DSML, namespaced XML, and bare JSON tool call lines", () => {
    const thinkRes = sanitizeModelLeaks("<think>推理过程</think>\n早安");
    expect(thinkRes.leaked).toBe(true);
    expect(thinkRes.kinds).toEqual(["think_tag"]);
    expect(thinkRes.text).toBe("早安");

    const dsmlRes = sanitizeModelLeaks(
      '<｜DSML｜invoke name="remember"><｜DSML｜parameter name="text">abc</｜DSML｜parameter></｜DSML｜invoke>好的',
    );
    expect(dsmlRes.leaked).toBe(true);
    expect(dsmlRes.kinds).toEqual(["dsml_tool_call"]);
    expect(dsmlRes.text).toBe("好的");

    const antmlRes = sanitizeModelLeaks(
      '<antml:function_calls><antml:invoke name="x">...</antml:invoke></antml:function_calls>嗯嗯',
    );
    expect(antmlRes.leaked).toBe(true);
    expect(antmlRes.kinds).toContain("xml_tool_call");
    expect(antmlRes.text).toBe("嗯嗯");

    const jsonRes = sanitizeModelLeaks(
      '{"name":"remember","arguments":{"text":"喜欢吃面"}}\n记下了',
    );
    expect(jsonRes.leaked).toBe(true);
    expect(jsonRes.kinds).toEqual(["json_tool_call"]);
    expect(jsonRes.text).toBe("记下了");
  });

  it("truncates unclosed tags hit by maxTokens without leaking inner thought", () => {
    const raw = '好的呀\n<invoke name="think">\n<parameter name="thought">被截断的思考';
    const res = sanitizeModelLeaks(raw);
    expect(res.leaked).toBe(true);
    expect(res.kinds).toContain("unclosed_tag");
    expect(res.text).toBe("好的呀");
  });

  it("returns empty string when entire output is a leaked block", () => {
    const raw = '<invoke name="think"><parameter name="thought">全都是思考</parameter></invoke>';
    const res = sanitizeModelLeaks(raw);
    expect(res.leaked).toBe(true);
    expect(res.text).toBe("");
    expect(stripModelLeaks(raw)).toBe("");
  });

  it("does not false-positive on normal Chinese chat, stickers, quotes, monologues, or math", () => {
    const normal = [
      "[表情:开心]",
      "[引用] 我点的不辣的",
      "（独白：有点困）",
      "最近在看《海边的卡夫卡》",
      "1 < 2 且 3 > 1",
    ].join("\n");

    const res = sanitizeModelLeaks(normal);
    expect(res.leaked).toBe(false);
    expect(res.kinds).toEqual([]);
    expect(res.text).toBe(normal);
  });
});

import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import {
  buildMentorReplyWebhookPayload,
  generateFeishuWebhookSignature,
  parseMentorReplyNotificationInput,
  sendMentorReplyWebhook,
  validateFeishuWebhookUrl,
} from "../lib/integrations/feishu-webhook.ts";

test("validates only Feishu custom-bot v2 webhook URLs", () => {
  assert.equal(
    validateFeishuWebhookUrl(
      "https://open.feishu.cn/open-apis/bot/v2/hook/example",
    ).hostname,
    "open.feishu.cn",
  );
  assert.throws(
    () => validateFeishuWebhookUrl("https://example.com/hook/secret"),
    /custom-bot v2/,
  );
});

test("generates the signature required by Feishu custom bots", () => {
  const timestamp = 1_599_360_473;
  const secret = "test-secret";
  const expected = createHmac("sha256", `${timestamp}\n${secret}`)
    .update("")
    .digest("base64");
  assert.equal(
    generateFeishuWebhookSignature(timestamp, secret),
    expected,
  );
});

test("builds a concise signed mentor-reply notification", () => {
  const payload = buildMentorReplyWebhookPayload(
    {
      sender: "王教授",
      receivedAt: "2026-07-29 18:00",
      subject: "Re: 一位本科生关于VLA模型强化学习后训练的请教",
      summary: "建议先做图像分支与动作分支的独立消融。",
      nextStep: "起草一封简短回复，交由用户审核。",
      gmailUrl: "https://mail.google.com/mail/#all/example",
    },
    { timestamp: 1_599_360_473, secret: "test-secret" },
  );
  assert.equal(payload.msg_type, "text");
  assert.equal(payload.timestamp, "1599360473");
  assert.match(payload.sign, /^[A-Za-z0-9+/]+=*$/);
  assert.match(payload.content.text, /导师回信提醒/);
  assert.match(payload.content.text, /建议下一步/);
});

test("accepts PowerShell UTF-8 BOM input without corrupting the notification", () => {
  const parsed = parseMentorReplyNotificationInput(
    `\uFEFF${JSON.stringify({
      sender: "系统连接测试",
      receivedAt: "2026-07-29 17:40:00",
      subject: "导师回信监控 Webhook 测试",
      summary: "连接成功。",
      nextStep: "无需操作。",
    })}`,
  );
  assert.equal(parsed.sender, "系统连接测试");
});

test("treats a Feishu application error as delivery failure", async () => {
  await assert.rejects(
    () =>
      sendMentorReplyWebhook(
        {
          sender: "导师",
          receivedAt: "2026-07-29 18:00",
          subject: "Re: test",
          summary: "reply",
          nextStep: "review",
        },
        {
          webhookUrl:
            "https://open.feishu.cn/open-apis/bot/v2/hook/example",
          fetchImpl: async () => ({
            ok: true,
            status: 200,
            json: async () => ({ code: 19024, msg: "Key Words Not Found" }),
          }),
        },
      ),
    /19024/,
  );
});

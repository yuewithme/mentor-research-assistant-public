import {
  parseMentorReplyNotificationInput,
  sendMentorReplyWebhook,
} from "../lib/integrations/feishu-webhook.ts";

async function readStdin() {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

try {
  const webhookUrl = process.env.FEISHU_WEBHOOK_URL?.trim();
  if (!webhookUrl) {
    throw new Error("FEISHU_WEBHOOK_URL is not configured.");
  }
  const notification = parseMentorReplyNotificationInput(await readStdin());

  await sendMentorReplyWebhook(notification, {
    webhookUrl,
    secret: process.env.FEISHU_WEBHOOK_SECRET?.trim() || undefined,
  });
  console.log(JSON.stringify({ ok: true, delivered: "feishu_webhook" }));
} catch (error) {
  console.error(
    JSON.stringify({
      ok: false,
      error: {
        code: "feishu_webhook_delivery_failed",
        message: error instanceof Error ? error.message : "Unknown error",
      },
    }),
  );
  process.exitCode = 5;
}

import { createHmac } from "node:crypto";

export type MentorReplyNotification = {
  sender: string;
  receivedAt: string;
  subject: string;
  summary: string;
  nextStep: string;
  gmailUrl?: string;
};

export function parseMentorReplyNotificationInput(value: string) {
  const notification = JSON.parse(
    value.replace(/^\uFEFF/u, ""),
  ) as Partial<MentorReplyNotification>;
  for (const field of [
    "sender",
    "receivedAt",
    "subject",
    "summary",
    "nextStep",
  ] as const) {
    if (!notification[field]?.trim()) {
      throw new Error(`Notification field ${field} is required.`);
    }
  }
  return notification as MentorReplyNotification;
}

type FetchLike = (
  input: string | URL,
  init?: RequestInit,
) => Promise<Pick<Response, "ok" | "status" | "json">>;

export function validateFeishuWebhookUrl(value: string) {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.hostname !== "open.feishu.cn" ||
    !url.pathname.startsWith("/open-apis/bot/v2/hook/")
  ) {
    throw new Error(
      "FEISHU_WEBHOOK_URL must be a Feishu custom-bot v2 webhook URL.",
    );
  }
  return url;
}

export function generateFeishuWebhookSignature(
  timestamp: number,
  secret: string,
) {
  return createHmac("sha256", `${timestamp}\n${secret}`)
    .update("")
    .digest("base64");
}

export function buildMentorReplyWebhookPayload(
  notification: MentorReplyNotification,
  options: { timestamp?: number; secret?: string } = {},
) {
  const lines = [
    "【导师回信提醒】",
    `发件人：${notification.sender}`,
    `收到时间：${notification.receivedAt}`,
    `主题：${notification.subject}`,
    `回信要点：${notification.summary}`,
    `建议下一步：${notification.nextStep}`,
  ];
  if (notification.gmailUrl) {
    lines.push(`Gmail：${notification.gmailUrl}`);
  }

  const payload: Record<string, unknown> = {
    msg_type: "text",
    content: { text: lines.join("\n") },
  };
  if (options.secret) {
    if (!options.timestamp) {
      throw new Error("A timestamp is required when webhook signing is enabled.");
    }
    payload.timestamp = String(options.timestamp);
    payload.sign = generateFeishuWebhookSignature(
      options.timestamp,
      options.secret,
    );
  }
  return payload;
}

export async function sendMentorReplyWebhook(
  notification: MentorReplyNotification,
  options: {
    webhookUrl: string;
    secret?: string;
    fetchImpl?: FetchLike;
    now?: Date;
  },
) {
  const url = validateFeishuWebhookUrl(options.webhookUrl);
  const timestamp = Math.floor((options.now ?? new Date()).getTime() / 1000);
  const payload = buildMentorReplyWebhookPayload(notification, {
    timestamp,
    secret: options.secret,
  });
  const body = JSON.stringify(payload);
  if (Buffer.byteLength(body, "utf8") > 20 * 1024) {
    throw new Error("Feishu webhook payload exceeds the 20 KB limit.");
  }

  const response = await (options.fetchImpl ?? fetch)(url, {
    method: "POST",
    headers: { "content-type": "application/json; charset=utf-8" },
    body,
    signal: AbortSignal.timeout(15_000),
  });
  const result = (await response.json()) as {
    code?: number;
    msg?: string;
    StatusCode?: number;
    StatusMessage?: string;
  };
  const applicationCode = result.code ?? result.StatusCode;
  if (!response.ok || applicationCode !== 0) {
    throw new Error(
      `Feishu webhook rejected the notification (${response.status}/${applicationCode ?? "unknown"}): ${result.msg ?? result.StatusMessage ?? "unknown error"}`,
    );
  }
  return { ok: true as const };
}

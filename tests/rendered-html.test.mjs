import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function render(path = "/") {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request(`http://localhost${path}`, {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );
}

test("server-renders the mentor research workspace", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>寻迹 · 导师研究助手<\/title>/i);
  assert.match(html, /从论文全集，到真正值得问的问题/);
  assert.match(html, /系统不会发送邮件/);
  assert.match(html, /证据 #12/);
  assert.doesNotMatch(html, /codex-preview|react-loading-skeleton/i);
});

test("server-renders the mentor and publication catalog", async () => {
  const response = await render("/mentors");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /导师档案与论文全集/);
  assert.match(html, /低于90%置信度不会自动确认/);
  assert.match(html, /导入并合并/);
});

test("server-renders the resumable full-text analysis queue", async () => {
  const response = await render("/analysis");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /论文上传与精读队列/);
  assert.match(html, /从检查点继续/);
  assert.match(html, /并发上限/);
});

test("server-renders the evidence-separated research profile workspace", async () => {
  const response = await render("/profiles");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /导师研究画像/);
  assert.match(html, /事实、跨论文分析和推测分开显示/);
  assert.match(html, /超过30篇时/);
});

test("server-renders the evidence-scored question candidate pool", async () => {
  const response = await render("/questions");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /问题候选池/);
  assert.match(html, /正文已回答风险/);
  assert.match(html, /首封邮件适用度/);
});

test("server-renders the human-reviewed email draft workspace", async () => {
  const response = await render("/drafts");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /邮件草稿与审核/);
  assert.match(html, /逐句依据/);
  assert.match(html, /系统没有发信能力/);
  assert.match(html, /已手动发送/);
});

test("server-renders source-grounded mentor discovery", async () => {
  const response = await render("/discover");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /导师发现与批量工作台/);
  assert.match(html, /只有你确认后才加入导师库/);
  assert.match(html, /不会自动开始论文精读/);
  assert.match(html, /当前公开数据源范围内/);
});

test("server-renders quality, cost, and data maintenance controls", async () => {
  const response = await render("/maintenance");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /质量、成本与数据维护/);
  assert.match(html, /模型与提示词版本/);
  assert.match(html, /质量快照/);
  assert.match(html, /相同 PDF \+ 模型 \+ 提示词版本/);
  assert.match(html, /永久删除导师数据/);
});

test("removes starter metadata and keeps the no-send invariant", async () => {
  const [page, layout, packageJson, schema] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
    readFile(new URL("../db/schema.ts", import.meta.url), "utf8"),
  ]);

  assert.match(page, /系统不会发送邮件/);
  assert.doesNotMatch(page, /sendEmail|smtp|nodemailer/i);
  assert.match(layout, /寻迹 · 导师研究助手/);
  assert.doesNotMatch(layout, /Starter Project|codex-preview/);
  assert.doesNotMatch(packageJson, /react-loading-skeleton/);
  assert.match(schema, /export const mentors/);
  assert.match(schema, /export const papers/);
  assert.match(schema, /export const evidence/);
});

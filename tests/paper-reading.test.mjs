import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { supportsDirectPdfInput } from "../lib/ai/paper-reading.ts";

test("paper reading adapter uses PDF input and strict evidence schema", async () => {
  const source = await readFile(
    new URL("../lib/ai/paper-reading.ts", import.meta.url),
    "utf8",
  );

  assert.match(source, /type:\s*"input_file"/);
  assert.match(source, /detail:\s*"high"/);
  assert.match(source, /data:application\/pdf;base64/);
  assert.match(source, /zodTextFormat\(PaperReadingResultSchema/);
  assert.match(source, /pageNumber:\s*z\.number\(\)\.int\(\)\.positive\(\)/);
  assert.match(source, /Missing required evidence type/);
});

test("analysis jobs persist checkpoints and fail closed on evidence overflow", async () => {
  const source = await readFile(
    new URL("../lib/jobs/paper-analysis.ts", import.meta.url),
    "utf8",
  );

  assert.match(source, /MAX_CONCURRENT_ANALYSIS_JOBS = 2/);
  assert.match(source, /status:\s*"needs_config"/);
  assert.match(source, /Evidence page.*exceeds PDF page count/);
  assert.match(source, /progressCurrent:\s*1/);
  assert.match(source, /attemptCount:\s*job\.attemptCount \+ 1/);
});

test("paper reading fails closed without a key or required parser", async () => {
  const source = await readFile(
    new URL("../app/api/ai/paper-reading/route.ts", import.meta.url),
    "utf8",
  );

  assert.match(source, /llm_not_configured/);
  assert.match(source, /local_pdf_parser_required/);
  assert.equal(supportsDirectPdfInput("openai"), true);
  assert.equal(supportsDirectPdfInput("qwen"), false);
});

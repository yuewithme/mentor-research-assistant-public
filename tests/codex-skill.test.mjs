import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const skillRoot = new URL(
  "../skills/find-and-contact-mentors/",
  import.meta.url,
);

test("Codex skill owns the evidence-grounded mentor workflow", async () => {
  const [skill, architecture, integration, quality, metadata] =
    await Promise.all([
      readFile(new URL("SKILL.md", skillRoot), "utf8"),
      readFile(new URL("references/architecture.md", skillRoot), "utf8"),
      readFile(new URL("references/project-integration.md", skillRoot), "utf8"),
      readFile(new URL("references/quality-gates.md", skillRoot), "utf8"),
      readFile(new URL("agents/openai.yaml", skillRoot), "utf8"),
    ]);

  assert.match(skill, /^name: find-and-contact-mentors$/m);
  assert.match(skill, /Discover and verify mentors/);
  assert.match(skill, /Pause once for a research field/);
  assert.match(skill, /require only two user decisions/);
  assert.match(skill, /three classic papers and three papers from the latest/);
  assert.match(skill, /without asking them to review a paper list/);
  assert.match(skill, /Read papers with Codex/);
  assert.match(skill, /Build the mentor profile/);
  assert.match(skill, /Develop one outreach question/);
  assert.match(skill, /Send an email only after the user\s+explicitly approves/);
  assert.match(skill, /approved reusable structure/);
  assert.match(architecture, /The Skill is a control policy executed by Codex/);
  assert.match(architecture, /Decision \| Codex \+ Skill/);
  assert.match(architecture, /Artifacts, not prose completion/);
  assert.match(architecture, /ReviewPackage/);
  assert.match(integration, /Qwen may remain for\s+optional bulk extraction/);
  assert.match(integration, /workflow import-field-plan/);
  assert.match(integration, /workflow choose-field/);
  assert.match(integration, /all six must complete before profile generation/);
  assert.match(quality, /Keep multi-view distinct from multi-modal/);
  assert.match(quality, /一位本科生关于\{具体研究方向\}的请教/);
  assert.match(quality, /Keep the following stable across mentors/);
  assert.match(quality, /After approval, sending is\s+permitted/);
  assert.match(metadata, /\$find-and-contact-mentors/);
});

test("skill context helper is read-only and uses complete mentor exports", async () => {
  const source = await readFile(
    new URL("scripts/fetch_mentor_context.mjs", skillRoot),
    "utf8",
  );

  assert.match(source, /\/api\/export\/mentors\//);
  assert.match(source, /\/api\/user-profile/);
  assert.match(source, /latestReadingByPaper/);
  assert.match(source, /evidenceCount/);
  assert.doesNotMatch(source, /method:\s*["'](?:POST|PUT|PATCH|DELETE)/);
  assert.doesNotMatch(source, /send(?:Email|Mail)|smtp|nodemailer/i);
});

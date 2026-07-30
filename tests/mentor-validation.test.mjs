import assert from "node:assert/strict";
import test from "node:test";
import { UpdateMentorSchema } from "../lib/validation/mentor.ts";

test("partial mentor updates do not inject create-time defaults", () => {
  const parsed = UpdateMentorSchema.parse({
    aliases: ["汤斯亮", "Tang Siliang"],
  });

  assert.deepEqual(parsed, {
    aliases: ["汤斯亮", "Tang Siliang"],
  });
  assert.equal("department" in parsed, false);
  assert.equal("researchKeywords" in parsed, false);
  assert.equal("identityStatus" in parsed, false);
  assert.equal("identityConfidence" in parsed, false);
});

test("mentor updates still reject empty patches", () => {
  assert.throws(() => UpdateMentorSchema.parse({}));
});

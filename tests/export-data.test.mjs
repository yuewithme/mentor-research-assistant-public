import assert from "node:assert/strict";
import test from "node:test";
import {
  D1_IN_QUERY_BATCH_SIZE,
  chunkForD1,
} from "../lib/d1-batches.ts";

test("large mentor exports stay below D1 bind-parameter limits", () => {
  const ids = Array.from({ length: 247 }, (_, index) => `paper-${index + 1}`);
  const batches = chunkForD1(ids);

  assert.deepEqual(batches.map((batch) => batch.length), [90, 90, 67]);
  assert.ok(batches.every((batch) => batch.length <= D1_IN_QUERY_BATCH_SIZE));
  assert.deepEqual(batches.flat(), ids);
});

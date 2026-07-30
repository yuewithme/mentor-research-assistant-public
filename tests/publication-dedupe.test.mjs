import assert from "node:assert/strict";
import test from "node:test";
import {
  determineAttributionStatus,
  mergeStringLists,
  normalizeDoi,
  titleFingerprint,
} from "../lib/publications/dedupe.ts";

test("normalizes DOI URLs and labels", () => {
  assert.equal(
    normalizeDoi("https://doi.org/10.1000/ABC.123."),
    "10.1000/abc.123",
  );
  assert.equal(normalizeDoi("DOI: 10.1000/Test"), "10.1000/test");
  assert.equal(normalizeDoi(""), null);
});

test("merges paper versions by a stable title fingerprint", () => {
  assert.equal(
    titleFingerprint("Grounded AI: A Reliable Method (Conference Version)"),
    titleFingerprint("Grounded AI — A Reliable Method"),
  );
});

test("deduplicates author names without losing order", () => {
  assert.deepEqual(
    mergeStringLists(["Ada Lovelace", "Alan Turing"], ["alan turing", "Grace Hopper"]),
    ["Ada Lovelace", "Alan Turing", "Grace Hopper"],
  );
});

test("requires manual review below the attribution threshold", () => {
  assert.equal(determineAttributionStatus(89), "pending");
  assert.equal(determineAttributionStatus(90), "confirmed");
});

// Tests for the pure model-name normalization. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { modelCandidates } from "./autodev.js";

test("raw model is always tried first", () => {
  assert.equal(modelCandidates("F150")[0], "F150");
  assert.equal(modelCandidates("Camry")[0], "Camry");
});

test("alias map produces the canonical Auto.dev spelling", () => {
  assert.ok(modelCandidates("F150").includes("F-150"));
  assert.ok(modelCandidates("mache").includes("Mustang Mach-E"));
  assert.ok(modelCandidates("Model3").includes("Model 3"));
  assert.ok(modelCandidates("cx5").includes("CX-5"));
  assert.ok(modelCandidates("crv").includes("CR-V"));
});

test("general letters+digits split covers unknown models", () => {
  const c = modelCandidates("Q50");
  assert.ok(c.includes("Q-50"));
  assert.ok(c.includes("Q 50"));
});

test("already-canonical names still work and stay first", () => {
  const c = modelCandidates("F-150");
  assert.equal(c[0], "F-150");
  assert.ok(c.includes("F150")); // collapse fallback
});

test("candidates are de-duplicated and case-insensitive", () => {
  const c = modelCandidates("Camry");
  const lower = c.map((x) => x.toLowerCase());
  assert.equal(new Set(lower).size, lower.length);
});

test("empty / missing model yields no candidates", () => {
  assert.deepEqual(modelCandidates(""), []);
  assert.deepEqual(modelCandidates(null), []);
});

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { generateFindingId } from "./finding-id";

describe("generateFindingId", () => {
  it("generates deterministic ID from same inputs", () => {
    const a = generateFindingId("report_1", 0, "SQL injection");
    const b = generateFindingId("report_1", 0, "SQL injection");
    assert.equal(a, b);
  });

  it("generates different IDs for different inputs", () => {
    const a = generateFindingId("report_1", 0, "SQL injection");
    const b = generateFindingId("report_1", 1, "XSS attack");
    assert.notEqual(a, b);
  });

  it("starts with finding_ prefix", () => {
    const id = generateFindingId("r", 0, "t");
    assert.ok(id.startsWith("finding_"));
  });

  it("has stable length", () => {
    const id = generateFindingId("r", 0, "t");
    assert.equal(id.length, 20);
  });
});

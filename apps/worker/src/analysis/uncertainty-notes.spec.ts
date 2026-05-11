import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  SecuritySignalsDto,
  ChangeGraphLiteDto,
  CHANGEGRAPH_LITE_VERSION
} from "@shipguard/shared";
import {
  UncertaintyNotesInput,
  generateDeterministicUncertaintyNotes
} from "./uncertainty-notes";

function makeInput(overrides: Partial<UncertaintyNotesInput> = {}): UncertaintyNotesInput {
  return {
    contextIsComplete: true,
    fetchErrors: [],
    security: undefined,
    changeGraph: undefined,
    hasCodeowners: true,
    highRiskPathsWithoutCI: 0,
    ...overrides
  };
}

function makeSecurity(overrides: Partial<SecuritySignalsDto> = {}): SecuritySignalsDto {
  return {
    prompt_injection_signals: [],
    redaction_applied: false,
    ...overrides
  };
}

function makeChangeGraph(overrides: Partial<ChangeGraphLiteDto> = {}): ChangeGraphLiteDto {
  return {
    version: CHANGEGRAPH_LITE_VERSION,
    file_classifications: [],
    dependency_edges: [],
    test_mappings: [],
    high_risk_paths: [],
    verified_checks: [],
    unverified_areas: [],
    risk_signals: [],
    test_signals: [],
    owners: [],
    generated_at: new Date().toISOString(),
    ...overrides
  };
}

describe("generateDeterministicUncertaintyNotes", () => {
  it("returns empty array when all conditions are fine", () => {
    const notes = generateDeterministicUncertaintyNotes(makeInput());
    assert.deepStrictEqual(notes, []);
  });

  it("generates note when context is incomplete", () => {
    const notes = generateDeterministicUncertaintyNotes(
      makeInput({ contextIsComplete: false })
    );
    assert.strictEqual(notes.length, 1);
    assert.ok(notes[0].note.includes("incomplete"));
    assert.ok(notes[0].impact.includes("Manual review"));
  });

  it("generates note when one fetch error exists", () => {
    const notes = generateDeterministicUncertaintyNotes(
      makeInput({ fetchErrors: [{ url: "https://example.com", status: 500 }] })
    );
    assert.strictEqual(notes.length, 1);
    assert.ok(notes[0].note.includes("1 fetch error(s)"));
  });

  it("generates note when multiple fetch errors exist", () => {
    const errors = [
      { url: "https://a.com", status: 500 },
      { url: "https://b.com", status: 503 },
      { url: "https://c.com", status: 404 }
    ];
    const notes = generateDeterministicUncertaintyNotes(
      makeInput({ fetchErrors: errors })
    );
    assert.strictEqual(notes.length, 1);
    assert.ok(notes[0].note.includes("3 fetch error(s)"));
  });

  it("generates note when prompt injection is detected", () => {
    const security = makeSecurity({
      prompt_injection_signals: [
        { detected: true, location: "body", phrase: "ignore previous", severity: "high" as const }
      ]
    });
    const notes = generateDeterministicUncertaintyNotes(
      makeInput({ security })
    );
    assert.strictEqual(notes.length, 1);
    assert.ok(notes[0].note.includes("prompt injection"));
  });

  it("does not generate injection note when signals array is empty", () => {
    const security = makeSecurity();
    const notes = generateDeterministicUncertaintyNotes(
      makeInput({ security })
    );
    assert.strictEqual(notes.length, 0);
  });

  it("generates note when no CODEOWNERS file exists", () => {
    const notes = generateDeterministicUncertaintyNotes(
      makeInput({ hasCodeowners: false })
    );
    assert.strictEqual(notes.length, 1);
    assert.ok(notes[0].note.includes("CODEOWNERS"));
  });

  it("generates note when high-risk paths lack CI", () => {
    const notes = generateDeterministicUncertaintyNotes(
      makeInput({ highRiskPathsWithoutCI: 2 })
    );
    assert.strictEqual(notes.length, 1);
    assert.ok(notes[0].note.includes("2 high-risk file(s)"));
    assert.ok(notes[0].impact.includes("regressions"));
  });

  it("generates note when unverified areas exceed 3", () => {
    const changeGraph = makeChangeGraph({
      unverified_areas: [
        { area: "a" } as any,
        { area: "b" } as any,
        { area: "c" } as any,
        { area: "d" } as any
      ]
    });
    const notes = generateDeterministicUncertaintyNotes(
      makeInput({ changeGraph })
    );
    assert.strictEqual(notes.length, 1);
    assert.ok(notes[0].note.includes("4 areas could not be verified"));
  });

  it("does not generate unverified areas note when count is exactly 3", () => {
    const changeGraph = makeChangeGraph({
      unverified_areas: [
        { area: "a" } as any,
        { area: "b" } as any,
        { area: "c" } as any
      ]
    });
    const notes = generateDeterministicUncertaintyNotes(
      makeInput({ changeGraph })
    );
    assert.strictEqual(notes.length, 0);
  });

  it("does not generate unverified areas note when count is less than 3", () => {
    const changeGraph = makeChangeGraph({
      unverified_areas: [{ area: "a" } as any]
    });
    const notes = generateDeterministicUncertaintyNotes(
      makeInput({ changeGraph })
    );
    assert.strictEqual(notes.length, 0);
  });

  it("generates multiple notes when multiple conditions trigger simultaneously", () => {
    const security = makeSecurity({
      prompt_injection_signals: [
        { detected: true, location: "body", phrase: "ignore", severity: "medium" as const }
      ]
    });
    const notes = generateDeterministicUncertaintyNotes(
      makeInput({
        contextIsComplete: false,
        fetchErrors: [{ error: "timeout" }],
        security,
        hasCodeowners: false,
        highRiskPathsWithoutCI: 1
      })
    );
    assert.strictEqual(notes.length, 5);
    assert.ok(notes[0].note.includes("incomplete"));
    assert.ok(notes[1].note.includes("fetch error"));
    assert.ok(notes[2].note.includes("prompt injection"));
    assert.ok(notes[3].note.includes("CODEOWNERS"));
    assert.ok(notes[4].note.includes("high-risk file(s)"));
  });

  it("generates all six notes when every condition triggers", () => {
    const security = makeSecurity({
      prompt_injection_signals: [
        { detected: true, location: "body", phrase: "ignore", severity: "high" as const }
      ]
    });
    const changeGraph = makeChangeGraph({
      unverified_areas: [
        { area: "a" } as any,
        { area: "b" } as any,
        { area: "c" } as any,
        { area: "d" } as any,
        { area: "e" } as any
      ]
    });
    const notes = generateDeterministicUncertaintyNotes(
      makeInput({
        contextIsComplete: false,
        fetchErrors: [{ error: "timeout" }],
        security,
        changeGraph,
        hasCodeowners: false,
        highRiskPathsWithoutCI: 3
      })
    );
    assert.strictEqual(notes.length, 6);
  });
});

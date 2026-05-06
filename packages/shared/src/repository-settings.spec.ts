import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_REPOSITORY_SETTINGS,
  normalizeRepositorySettings,
  TEMPLATE_RULESET_VERSION
} from "./index";

describe("Repository settings contract", () => {
  it("normalizes missing settings to Sprint 7 defaults", () => {
    const settings = normalizeRepositorySettings({});

    assert.deepEqual(settings, DEFAULT_REPOSITORY_SETTINGS);
    assert.equal(settings.ruleset_version, TEMPLATE_RULESET_VERSION);
    assert.equal(settings.publish_pr_comment, false);
  });

  it("rejects enabling PR comments in Sprint 7", () => {
    assert.throws(
      () => normalizeRepositorySettings({ publish_pr_comment: true }),
      /publish_pr_comment is not supported/
    );
  });

  it("rejects invalid custom risk path severity", () => {
    assert.throws(
      () =>
        normalizeRepositorySettings({
          risk_paths: [
            {
              id: "risk_billing",
              name: "Billing",
              patterns: ["services/billing/**"],
              severity: "severe",
              enabled: true
            }
          ]
        }),
      /risk_paths\[0\]\.severity/
    );
  });
});

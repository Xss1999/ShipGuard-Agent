import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  isAllowedRepositoryPermission,
  mapGithubPermissionError,
  toRepositoryPermissionDecision
} from "./github-repo-permission-checker";

describe("GitHub repository permission mapping", () => {
  it("allows read-like and write-like permissions", () => {
    for (const permission of ["read", "triage", "write", "maintain", "admin"]) {
      assert.equal(isAllowedRepositoryPermission(permission), true);
    }
  });

  it("denies none, empty, and unknown permissions", () => {
    for (const permission of ["none", "", "unknown"]) {
      assert.equal(isAllowedRepositoryPermission(permission), false);
    }
  });

  it("normalizes GitHub permission responses into an access decision", () => {
    assert.deepEqual(
      toRepositoryPermissionDecision({
        permission: "read",
        role_name: "read"
      }),
      {
        allowed: true,
        permission: "read",
        roleName: "read"
      }
    );
    assert.deepEqual(
      toRepositoryPermissionDecision({
        permission: "none",
        role_name: "none"
      }),
      {
        allowed: false,
        permission: "none",
        roleName: "none"
      }
    );
  });

  it("maps 404 and 403 GitHub errors to denied access instead of retrying", () => {
    assert.deepEqual(mapGithubPermissionError({ status: 404 }), {
      allowed: false,
      permission: "none",
      roleName: "none"
    });
    assert.deepEqual(mapGithubPermissionError({ status: 403 }), {
      allowed: false,
      permission: "none",
      roleName: "none"
    });
  });
});

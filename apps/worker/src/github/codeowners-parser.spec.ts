import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseCodeowners, matchCodeowners } from "./codeowners-parser";

describe("parseCodeowners", () => {
  it("parses basic rules with pattern and owners", () => {
    const rules = parseCodeowners("*.ts @frontend\n/src/auth/ @security");
    assert.deepStrictEqual(rules, [
      { pattern: "*.ts", owners: ["@frontend"], optional: false },
      { pattern: "/src/auth/", owners: ["@security"], optional: false },
    ]);
  });

  it("parses optional reviewers with ^ prefix", () => {
    const rules = parseCodeowners("^/docs/ @docs-team");
    assert.deepStrictEqual(rules, [
      { pattern: "/docs/", owners: ["@docs-team"], optional: true },
    ]);
  });

  it("skips empty lines and comments", () => {
    const content = "# This is a comment\n\n*.ts @frontend\n\n# Another comment\n*.go @backend\n";
    const rules = parseCodeowners(content);
    assert.deepStrictEqual(rules, [
      { pattern: "*.ts", owners: ["@frontend"], optional: false },
      { pattern: "*.go", owners: ["@backend"], optional: false },
    ]);
  });

  it("parses multiple owners on a single line", () => {
    const rules = parseCodeowners("*.go @backend @platform");
    assert.deepStrictEqual(rules, [
      { pattern: "*.go", owners: ["@backend", "@platform"], optional: false },
    ]);
  });

  it("skips lines with no owners", () => {
    const rules = parseCodeowners("*.ts");
    assert.deepStrictEqual(rules, []);
  });

  it("returns empty array for empty string", () => {
    const rules = parseCodeowners("");
    assert.deepStrictEqual(rules, []);
  });
});

describe("matchCodeowners", () => {
  it("matches glob patterns", () => {
    const rules = parseCodeowners("*.ts @frontend");
    const owners = matchCodeowners("src/app.ts", rules);
    assert.deepStrictEqual(owners, ["@frontend"]);
  });

  it("matches path prefixes", () => {
    const rules = parseCodeowners("/src/auth/ @security");
    const owners = matchCodeowners("src/auth/login.ts", rules);
    assert.deepStrictEqual(owners, ["@security"]);
  });

  it("matches double-star patterns", () => {
    const rules = parseCodeowners("src/**/test @qa-team");
    const owners = matchCodeowners("src/a/b/test", rules);
    assert.deepStrictEqual(owners, ["@qa-team"]);
  });

  it("returns empty array for unmatched files", () => {
    const rules = parseCodeowners("*.ts @frontend");
    const owners = matchCodeowners("src/app.go", rules);
    assert.deepStrictEqual(owners, []);
  });

  it("skips optional rules", () => {
    const rules = parseCodeowners("^/docs/ @docs-team\n*.ts @frontend");
    const owners = matchCodeowners("docs/guide.md", rules);
    assert.deepStrictEqual(owners, []);
  });

  it("first match wins based on CODEOWNERS ordering", () => {
    const content = "*.ts @frontend\n/src/auth/*.ts @security";
    const rules = parseCodeowners(content);
    const owners = matchCodeowners("src/auth/login.ts", rules);
    assert.deepStrictEqual(owners, ["@frontend"]);
  });
});

describe("Edge cases", () => {
  it("matches file at root with glob extension", () => {
    const rules = parseCodeowners("*.md @docs-team");
    const owners = matchCodeowners("README.md", rules);
    assert.deepStrictEqual(owners, ["@docs-team"]);
  });

  it("matches deep path with double-star", () => {
    const rules = parseCodeowners("/src/**/auth/ @auth-team");
    const owners = matchCodeowners("src/modules/auth/oauth/handler.ts", rules);
    assert.deepStrictEqual(owners, ["@auth-team"]);
  });
});

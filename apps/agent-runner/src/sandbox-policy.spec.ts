import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  getDefaultSandboxPolicy,
  loadSandboxPolicy,
  type SandboxPolicy
} from "./sandbox-policy";

const classicGitHubToken = "ghp_" + "abc123def456";
const fineGrainedGitHubToken = "github_pat_" + "abc123";
const openAiApiKey = "sk-" + "abcdefghijklmnop";
const awsAccessKey = "AKIA" + "IOSFODNN7EXAMPLE";
const rsaPrivateKeyHeader = "-----BEGIN " + "RSA PRIVATE KEY-----";
const ecPrivateKeyHeader = "-----BEGIN " + "EC PRIVATE KEY-----";
const apiKeyAssignment = "api_key=" + "sk_live_abc123";
const githubTokenAssignment = "token=" + "ghp_secret123";

describe("getDefaultSandboxPolicy", () => {
  it("returns a complete policy with all required fields", () => {
    const policy = getDefaultSandboxPolicy();

    assert.equal(policy.name, "shipguard-default");
    assert.equal(policy.networkRestrict, "block_all");
    assert.equal(policy.maxRuntimeSeconds, 900);
    assert.equal(policy.maxPatchBytes, 262_144);
    assert.equal(policy.maxFilesChanged, 200);
    assert.ok(Array.isArray(policy.commandWhitelist));
    assert.ok(Array.isArray(policy.commandBlacklist));
    assert.ok(Array.isArray(policy.networkAllowlist));
    assert.ok(Array.isArray(policy.forbiddenPaths));
    assert.ok(Array.isArray(policy.secretPatterns));
    assert.ok(Array.isArray(policy.envAllowlist));
    assert.ok(Array.isArray(policy.envBlocklist));
  });

  it("forbidden paths include env patterns", () => {
    const policy = getDefaultSandboxPolicy();

    const matchesEnv = (path: string) =>
      policy.forbiddenPaths.some((p) => p.test(path));

    assert.equal(matchesEnv(".env"), true, ".env should be forbidden");
    assert.equal(matchesEnv(".env.local"), true, ".env.local should be forbidden");
    assert.equal(matchesEnv("src/.env"), true, "src/.env should be forbidden");
    assert.equal(matchesEnv(".pem"), true, ".pem should be forbidden");
    assert.equal(matchesEnv("cert.pem"), true, "cert.pem should be forbidden");
    assert.equal(matchesEnv(".key"), true, ".key should be forbidden");
    assert.equal(matchesEnv(".ssh/id_rsa"), true, ".ssh/id_rsa should be forbidden");
    assert.equal(matchesEnv(".ssh/id_ed25519"), true, ".ssh/id_ed25519 should be forbidden");
    assert.equal(matchesEnv("src/private-key-file"), true, "private-key should be forbidden");
    assert.equal(matchesEnv("deploy/online/prod.env"), true, "deploy env should be forbidden");
    assert.equal(matchesEnv("credentials.json"), true, "credentials.json should be forbidden");
    assert.equal(matchesEnv(".aws/config"), true, ".aws/config should be forbidden");
    assert.equal(matchesEnv(".npmrc"), true, ".npmrc should be forbidden");
    assert.equal(matchesEnv(".netrc"), true, ".netrc should be forbidden");
    assert.equal(matchesEnv("src/main.ts"), false, "src/main.ts should be allowed");
    assert.equal(matchesEnv("tests/billing.test.ts"), false, "test file should be allowed");
  });

  it("secret patterns detect common credential formats", () => {
    const policy = getDefaultSandboxPolicy();
    const matchesSecret = (text: string) =>
      policy.secretPatterns.some((p) => p.test(text));

    assert.equal(matchesSecret(classicGitHubToken), true, "GitHub PAT should be detected");
    // fine-grained PAT uses github_pat_ prefix which is not in gh[pousr]_ pattern
    assert.equal(matchesSecret(fineGrainedGitHubToken), false, "fine-grained PAT is not covered by current pattern");
    assert.equal(matchesSecret(openAiApiKey), true, "OpenAI API key should be detected");
    assert.equal(matchesSecret(awsAccessKey), true, "AWS access key should be detected");
    assert.equal(matchesSecret("postgres://user:pass@host/db"), true, "Postgres URL should be detected");
    assert.equal(matchesSecret("postgresql://localhost/mydb"), true, "PostgreSQL URL variant");
    assert.equal(matchesSecret("mysql://root:secret@localhost/db"), true, "MySQL URL should be detected");
    assert.equal(matchesSecret("mongodb://localhost:27017/db"), true, "MongoDB URL should be detected");
    assert.equal(matchesSecret("mongodb+srv://cluster.mongodb.net/db"), true, "MongoDB SRV URL");
    assert.equal(matchesSecret("redis://localhost:6379"), true, "Redis URL should be detected");
    assert.equal(matchesSecret(apiKeyAssignment), true, "api_key pattern");
    assert.equal(matchesSecret(githubTokenAssignment), true, "token= pattern");
    assert.equal(matchesSecret("password=supersecret"), true, "password= pattern");
    assert.equal(matchesSecret(rsaPrivateKeyHeader), true, "PEM private key header");
    assert.equal(matchesSecret(ecPrivateKeyHeader), true, "EC private key header");
    // JWT token
    assert.equal(
      matchesSecret("eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U"),
      true,
      "JWT token should be detected"
    );
    // 不应匹配的普通内容
    assert.equal(matchesSecret("This is a normal code comment"), false, "Normal text should not match");
    assert.equal(matchesSecret("const key = computeKey(input)"), false, "Code variable should not match");
  });

  it("envAllowlist includes safe system env vars", () => {
    const policy = getDefaultSandboxPolicy();

    assert.ok(policy.envAllowlist.includes("PATH"));
    assert.ok(policy.envAllowlist.includes("HOME"));
    assert.ok(policy.envAllowlist.includes("USER"));
    assert.ok(policy.envAllowlist.includes("LANG"));
    assert.ok(policy.envAllowlist.includes("TERM"));
    assert.ok(policy.envAllowlist.includes("DEEPSEEK_API_KEY"));
    assert.ok(policy.envAllowlist.includes("OPENCODE_MODEL"));
    assert.ok(policy.envAllowlist.includes("OPENCODE_HOME"));
  });

  it("envBlocklist blocks sensitive environment variables", () => {
    const policy = getDefaultSandboxPolicy();

    assert.ok(policy.envBlocklist.includes("DATABASE_URL"));
    assert.ok(policy.envBlocklist.includes("REDIS_URL"));
    assert.ok(policy.envBlocklist.includes("GITHUB_PRIVATE_KEY"));
    assert.ok(policy.envBlocklist.includes("SHIPGUARD_INTERNAL_API_TOKEN"));
    assert.ok(policy.envBlocklist.includes("AWS_SECRET_ACCESS_KEY"));
    assert.ok(policy.envBlocklist.includes("AWS_ACCESS_KEY_ID"));
    assert.ok(policy.envBlocklist.includes("GITHUB_TOKEN"));
    assert.ok(policy.envBlocklist.includes("GITHUB_OAUTH_CLIENT_ID"));
    assert.ok(policy.envBlocklist.includes("GITHUB_OAUTH_CLIENT_SECRET"));
  });
});

describe("loadSandboxPolicy", () => {
  const previousEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    // 保存环境变量
    const vars = [
      "SANDBOX_POLICY_PATH",
      "SANDBOX_POLICY_JSON",
      "AGENT_MAX_PATCH_BYTES",
      "OPENCODE_MAX_RUNTIME_SECONDS",
      "AGENT_MAX_FILES_CHANGED",
      "AGENT_ENV_ALLOWLIST",
      "AGENT_ENV_BLOCKLIST"
    ];
    for (const v of vars) {
      previousEnv[v] = process.env[v];
    }
  });

  afterEach(() => {
    // 恢复环境变量
    for (const [k, v] of Object.entries(previousEnv)) {
      if (v === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = v;
      }
    }
  });

  it("returns default policy when no env vars are set", () => {
    delete process.env.SANDBOX_POLICY_PATH;
    delete process.env.SANDBOX_POLICY_JSON;

    const policy = loadSandboxPolicy();

    assert.equal(policy.name, "shipguard-default");
    assert.equal(policy.maxPatchBytes, 262_144);
    assert.equal(policy.maxRuntimeSeconds, 900);
    assert.equal(policy.maxFilesChanged, 200);
  });

  it("overrides numeric fields from individual env vars", () => {
    delete process.env.SANDBOX_POLICY_PATH;
    delete process.env.SANDBOX_POLICY_JSON;

    process.env.AGENT_MAX_PATCH_BYTES = "524288";
    process.env.OPENCODE_MAX_RUNTIME_SECONDS = "1800";
    process.env.AGENT_MAX_FILES_CHANGED = "50";

    const policy = loadSandboxPolicy();

    assert.equal(policy.maxPatchBytes, 524288);
    assert.equal(policy.maxRuntimeSeconds, 1800);
    assert.equal(policy.maxFilesChanged, 50);
  });

  it("overrides env allowlist from AGENT_ENV_ALLOWLIST", () => {
    delete process.env.SANDBOX_POLICY_PATH;
    delete process.env.SANDBOX_POLICY_JSON;

    process.env.AGENT_ENV_ALLOWLIST = "PATH,HOME,CUSTOM_VAR";

    const policy = loadSandboxPolicy();

    assert.deepEqual(policy.envAllowlist, ["PATH", "HOME", "CUSTOM_VAR"]);
  });

  it("overrides env blocklist from AGENT_ENV_BLOCKLIST", () => {
    delete process.env.SANDBOX_POLICY_PATH;
    delete process.env.SANDBOX_POLICY_JSON;

    process.env.AGENT_ENV_BLOCKLIST = "DATABASE_URL,REDIS_URL,CUSTOM_SECRET";

    const policy = loadSandboxPolicy();

    assert.deepEqual(policy.envBlocklist, ["DATABASE_URL", "REDIS_URL", "CUSTOM_SECRET"]);
  });

  it("loads policy from SANDBOX_POLICY_JSON env var", () => {
    delete process.env.SANDBOX_POLICY_PATH;

    process.env.SANDBOX_POLICY_JSON = JSON.stringify({
      name: "json-config-policy",
      maxPatchBytes: 1_000_000,
      maxFilesChanged: 100,
      envAllowlist: ["PATH", "HOME", "JSON_VAR"],
      envBlocklist: ["JSON_SECRET"]
    });

    const policy = loadSandboxPolicy();

    assert.equal(policy.name, "json-config-policy");
    assert.equal(policy.maxPatchBytes, 1_000_000);
    assert.equal(policy.maxFilesChanged, 100);
    assert.deepEqual(policy.envAllowlist, ["PATH", "HOME", "JSON_VAR"]);
    assert.deepEqual(policy.envBlocklist, ["JSON_SECRET"]);
  });

  it("falls back to defaults when SANDBOX_POLICY_JSON is invalid", () => {
    delete process.env.SANDBOX_POLICY_PATH;
    process.env.SANDBOX_POLICY_JSON = "{invalid json";

    // 不应抛出异常
    const policy = loadSandboxPolicy();

    // 应返回默认值
    assert.equal(policy.name, "shipguard-default");
    assert.equal(policy.maxPatchBytes, 262_144);
  });

  it("loads policy JSON with forbiddenPaths as string patterns", () => {
    delete process.env.SANDBOX_POLICY_PATH;

    process.env.SANDBOX_POLICY_JSON = JSON.stringify({
      forbiddenPaths: ["\\.env$", "credentials\\.json$"],
      secretPatterns: ["my-custom-pattern"]
    });

    const policy = loadSandboxPolicy();

    // forbiddenPaths 和 secretPatterns 应该被转为 RegExp
    assert.equal(policy.forbiddenPaths.length, 2);
    assert.ok(policy.forbiddenPaths[0] instanceof RegExp);
    assert.ok(policy.forbiddenPaths[1] instanceof RegExp);
    assert.equal(policy.forbiddenPaths[0]!.test(".env"), true);
    assert.equal(policy.forbiddenPaths[1]!.test("credentials.json"), true);

    assert.equal(policy.secretPatterns.length, 1);
    assert.ok(policy.secretPatterns[0] instanceof RegExp);
    assert.equal(policy.secretPatterns[0]!.test("my-custom-pattern"), true);
  });

  it("SANDBOX_POLICY_JSON partial overrides keep defaults for other fields", () => {
    delete process.env.SANDBOX_POLICY_PATH;

    process.env.SANDBOX_POLICY_JSON = JSON.stringify({
      maxPatchBytes: 999
    });

    const policy = loadSandboxPolicy();

    // 只覆盖了 maxPatchBytes，其他字段应保持默认
    assert.equal(policy.maxPatchBytes, 999);
    assert.equal(policy.maxRuntimeSeconds, 900); // 默认值保持不变
    assert.equal(policy.maxFilesChanged, 200);   // 默认值保持不变
    assert.equal(policy.name, "shipguard-default");
  });
});

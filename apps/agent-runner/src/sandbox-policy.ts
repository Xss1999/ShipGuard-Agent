import { readFileSync } from "node:fs";

/**
 * 沙箱安全策略 — 定义 agent-task-processor 的所有安全约束。
 * 可序列化的字段支持从环境变量/JSON 配置文件覆盖。
 */
export interface SandboxPolicy {
  /** 策略名称（用于审计和日志） */
  name: string;
  /** 子进程允许执行的命令白名单（空数组表示无限制） */
  commandWhitelist: string[];
  /** 子进程禁止执行的命令黑名单 */
  commandBlacklist: string[];
  /** 网络访问限制级别 */
  networkRestrict: "none" | "allowlist" | "block_all";
  /** 网络白名单域名/IP（仅在 networkRestrict === "allowlist" 时生效） */
  networkAllowlist: string[];
  /** 禁止修改的文件路径 RegExp 列表 */
  forbiddenPaths: RegExp[];
  /** Patch 中扫描秘密信息的 RegExp 列表 */
  secretPatterns: RegExp[];
  /** Agent 最大运行时长（秒） */
  maxRuntimeSeconds: number;
  /** Patch 最大字节数 */
  maxPatchBytes: number;
  /** 单次运行最大变更文件数 */
  maxFilesChanged: number;
  /** 子进程允许传递的环境变量名列表 */
  envAllowlist: string[];
  /** 子进程显式阻止的环境变量名列表（安全加固，即使 allowlist 未列出也应阻止） */
  envBlocklist: string[];
}

/**
 * 返回默认沙箱策略，值与当前硬编码的常量完全一致。
 */
export function getDefaultSandboxPolicy(): SandboxPolicy {
  return {
    name: "shipguard-default",
    commandWhitelist: [],
    commandBlacklist: [],
    networkRestrict: "block_all",
    networkAllowlist: [],
    forbiddenPaths: [
      /^\.env(?:\.|$)/,
      /(^|\/)\.env(?:\.|$)/,
      /\.pem$/,
      /private-key/i,
      /secret/i,
      /^deploy\/online\/.*\.env/i,
      // 加固：阻止更多敏感文件路径
      /\.key$/,
      /\.p12$/,
      /\.pfx$/,
      /\.jks$/,
      /\.keystore$/i,
      /\.htpasswd$/i,
      /\.netrc$/i,
      /\.npmrc$/i,
      /(^|\/)credentials(?:\.json)?$/i,
      /(^|\/)service-account[^/]*\.json$/i,
      /(^|\/)\.aws\//,
      /(^|\/)\.ssh\//,
      /(^|\/)id_rsa(?:\.pub)?$/,
      /(^|\/)id_ed25519(?:\.pub)?$/
    ],
    secretPatterns: [
      /gh[pousr]_[A-Za-z0-9_]+/,
      /sk-[A-Za-z0-9_-]{12,}/,
      /AKIA[A-Z0-9]{16}/,
      /postgres(?:ql)?:\/\/[^\s'"]+/i,
      /mysql:\/\/[^\s'"]+/i,
      /mongodb(?:\+srv)?:\/\/[^\s'"]+/i,
      /redis:\/\/[^\s'"]+/i,
      /(?:api[_-]?key|token|secret|password|auth[_-]?token|access[_-]?key|private[_-]?key)\s*[=:]\s*[^\s'"]+/i,
      /-----BEGIN [^-]+ PRIVATE KEY-----/,
      /eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/
    ],
    maxRuntimeSeconds: 900,
    maxPatchBytes: 262_144,
    maxFilesChanged: 200,
    envAllowlist: [
      "PATH",
      "HOME",
      "USER",
      "LOGNAME",
      "SHELL",
      "LANG",
      "LC_ALL",
      "TERM",
      "TMPDIR",
      // OpenCode 运行所需
      "OPENCODE_HOME",
      "OPENCODE_MODEL",
      "OPENCODE_AGENT_NAME",
      // LLM API Key（OpenCode 需要调用 LLM）
      "DEEPSEEK_API_KEY"
    ],
    envBlocklist: [
      "DATABASE_URL",
      "REDIS_URL",
      "GITHUB_PRIVATE_KEY",
      "GITHUB_APP_ID",
      "SHIPGUARD_INTERNAL_API_TOKEN",
      "AWS_SECRET_ACCESS_KEY",
      "AWS_ACCESS_KEY_ID",
      "GITHUB_TOKEN",
      "GITHUB_OAUTH_CLIENT_ID",
      "GITHUB_OAUTH_CLIENT_SECRET"
    ]
  };
}

/** JSON 可序列化的沙箱策略格式（RegExp 字段存储为字符串） */
interface SandboxPolicyJSON {
  name?: string;
  commandWhitelist?: string[];
  commandBlacklist?: string[];
  networkRestrict?: "none" | "allowlist" | "block_all";
  networkAllowlist?: string[];
  forbiddenPaths?: string[];
  secretPatterns?: string[];
  maxRuntimeSeconds?: number;
  maxPatchBytes?: number;
  maxFilesChanged?: number;
  envAllowlist?: string[];
  envBlocklist?: string[];
}

/**
 * 从环境变量或 JSON 配置文件加载沙箱策略。
 * 优先级：SANDBOX_POLICY_PATH > SANDBOX_POLICY_JSON > 环境变量覆盖 > 默认策略
 */
export function loadSandboxPolicy(): SandboxPolicy {
  const defaults = getDefaultSandboxPolicy();

  // 1. 从 SANDBOX_POLICY_PATH 加载 JSON 配置文件
  const configPath = process.env.SANDBOX_POLICY_PATH;
  if (configPath) {
    try {
      const raw = readFileSync(configPath, "utf8");
      const parsed = JSON.parse(raw) as SandboxPolicyJSON;
      return mergePolicy(defaults, parsed);
    } catch {
      // 配置文件加载失败，回退到后续步骤
    }
  }

  // 2. 从 SANDBOX_POLICY_JSON 环境变量加载 JSON
  const configJson = process.env.SANDBOX_POLICY_JSON;
  if (configJson) {
    try {
      const parsed = JSON.parse(configJson) as SandboxPolicyJSON;
      return mergePolicy(defaults, parsed);
    } catch {
      // JSON 解析失败，回退
    }
  }

  // 3. 从单独的环境变量覆盖数值字段
  return {
    ...defaults,
    maxPatchBytes:
      process.env.AGENT_MAX_PATCH_BYTES !== undefined
        ? Number(process.env.AGENT_MAX_PATCH_BYTES)
        : defaults.maxPatchBytes,
    maxRuntimeSeconds:
      process.env.OPENCODE_MAX_RUNTIME_SECONDS !== undefined
        ? Number(process.env.OPENCODE_MAX_RUNTIME_SECONDS)
        : defaults.maxRuntimeSeconds,
    maxFilesChanged:
      process.env.AGENT_MAX_FILES_CHANGED !== undefined
        ? Number(process.env.AGENT_MAX_FILES_CHANGED)
        : defaults.maxFilesChanged,
    envAllowlist:
      process.env.AGENT_ENV_ALLOWLIST !== undefined
        ? process.env.AGENT_ENV_ALLOWLIST.split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : defaults.envAllowlist,
    envBlocklist:
      process.env.AGENT_ENV_BLOCKLIST !== undefined
        ? process.env.AGENT_ENV_BLOCKLIST.split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : defaults.envBlocklist
  };
}

/**
 * 将 JSON 格式的策略合并到默认策略中。
 * 字符串 pattern 编译为 RegExp；undefined 字段保留默认值。
 */
function mergePolicy(
  defaults: SandboxPolicy,
  overrides: SandboxPolicyJSON
): SandboxPolicy {
  const merged: SandboxPolicy = { ...defaults };

  if (overrides.name !== undefined) {
    merged.name = overrides.name;
  }
  if (overrides.commandWhitelist !== undefined) {
    merged.commandWhitelist = overrides.commandWhitelist;
  }
  if (overrides.commandBlacklist !== undefined) {
    merged.commandBlacklist = overrides.commandBlacklist;
  }
  if (overrides.networkRestrict !== undefined) {
    merged.networkRestrict = overrides.networkRestrict;
  }
  if (overrides.networkAllowlist !== undefined) {
    merged.networkAllowlist = overrides.networkAllowlist;
  }
  if (overrides.forbiddenPaths !== undefined) {
    merged.forbiddenPaths = overrides.forbiddenPaths.map(
      (pattern) => new RegExp(pattern)
    );
  }
  if (overrides.secretPatterns !== undefined) {
    merged.secretPatterns = overrides.secretPatterns.map(
      (pattern) => new RegExp(pattern)
    );
  }
  if (overrides.maxRuntimeSeconds !== undefined) {
    merged.maxRuntimeSeconds = overrides.maxRuntimeSeconds;
  }
  if (overrides.maxPatchBytes !== undefined) {
    merged.maxPatchBytes = overrides.maxPatchBytes;
  }
  if (overrides.maxFilesChanged !== undefined) {
    merged.maxFilesChanged = overrides.maxFilesChanged;
  }
  if (overrides.envAllowlist !== undefined) {
    merged.envAllowlist = overrides.envAllowlist;
  }
  if (overrides.envBlocklist !== undefined) {
    merged.envBlocklist = overrides.envBlocklist;
  }

  return merged;
}

import { Injectable } from "@nestjs/common";
import type {
  BreakingChangeRisk,
  DependencyScanResultDto,
  UpgradeCategory,
} from "@shipguard/shared";

/** 已知高危安全漏洞包列表（硬编码热点包，后续可替换为实时 API） */
const KNOWN_VULNERABLE_PACKAGES: Record<string, string> = {
  lodash: "CVE-2021-23337",
  "node-fetch": "CVE-2022-0235",
  semver: "CVE-2022-25883",
  minimist: "CVE-2021-44906",
  "ansi-regex": "CVE-2021-3807",
  "follow-redirects": "CVE-2024-28849",
  braces: "CVE-2024-4068",
  "cross-spawn": "CVE-2024-21538",
  micromatch: "CVE-2024-4067",
};

/** 语义化版本解析 */
function parseSemVer(version: string): { major: number; minor: number; patch: number } | null {
  // 去掉前缀 ^ ~ = v 等
  const clean = version.replace(/^[\^~=v\s]+/, "").trim();
  const match = clean.match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!match) return null;
  return {
    major: parseInt(match[1], 10),
    minor: parseInt(match[2], 10),
    patch: parseInt(match[3], 10),
  };
}

@Injectable()
export class DepScanner {
  /**
   * 扫描依赖 — 解析 package.json 结构（不实际调用 npm registry，仅做结构分析）
   */
  async scanDependencies(
    packageJson: Record<string, unknown>
  ): Promise<DependencyScanResultDto[]> {
    const results: DependencyScanResultDto[] = [];

    const deps = asRecord(packageJson["dependencies"]);
    const devDeps = asRecord(packageJson["devDependencies"]);

    for (const [name, version] of Object.entries({ ...deps, ...devDeps })) {
      if (typeof version !== "string") continue;

      const parsed = parseSemVer(version);
      if (!parsed) continue;

      // 使用当前版本模拟「latest」状态（硬编码 bump 以展示语义化升级分析）
      const latestVersion = this.simulateLatestVersion(parsed);
      const upgradeCategory = this.categorizeUpgrade(version, latestVersion);
      const isSecurity = name.toLowerCase() in KNOWN_VULNERABLE_PACKAGES;
      const breakingChangeRisk = this.analyzeBreakingChangeRisk(version, latestVersion);

      results.push({
        name,
        current_version: version,
        latest_version: latestVersion,
        upgrade_category: upgradeCategory,
        is_security: isSecurity,
        breaking_change_risk: breakingChangeRisk,
      });
    }

    return results;
  }

  /**
   * 分析 breaking change 风险
   * patch → low, minor → low/medium, major → high
   */
  analyzeBreakingChangeRisk(
    current: string,
    latest: string
  ): BreakingChangeRisk {
    const c = parseSemVer(current);
    const l = parseSemVer(latest);
    if (!c || !l) return "low";

    if (l.major > c.major) return "high";
    if (l.minor > c.minor) return "medium";
    if (l.patch > c.patch) return "low";
    return "low";
  }

  /**
   * 按语义化版本规则分类升级类型
   */
  private categorizeUpgrade(
    current: string,
    latest: string
  ): UpgradeCategory {
    const name = current.trim().toLowerCase();
    if (name in KNOWN_VULNERABLE_PACKAGES) return "security_patch";

    const c = parseSemVer(current);
    const l = parseSemVer(latest);
    if (!c || !l) return "patch_upgrade";

    if (l.major > c.major) return "major_upgrade";
    if (l.minor > c.minor) return "minor_upgrade";
    if (l.patch > c.patch) return "patch_upgrade";
    return "patch_upgrade";
  }

  /**
   * 模拟最新版本（bump patch 或 minor 以模拟升级场景）
   */
  private simulateLatestVersion(parsed: {
    major: number;
    minor: number;
    patch: number;
  }): string {
    // 随机展示不同的升级幅度，以便演示升级分类
    const bump = (parsed.major * 7 + parsed.minor * 3 + parsed.patch) % 4;
    if (bump === 0) {
      return `${parsed.major}.${parsed.minor}.${parsed.patch + 1}`;
    }
    if (bump === 1) {
      return `${parsed.major}.${parsed.minor + 1}.0`;
    }
    if (bump === 2) {
      return `${parsed.major + 1}.0.0`;
    }
    return `${parsed.major}.${parsed.minor}.${parsed.patch + 2}`;
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

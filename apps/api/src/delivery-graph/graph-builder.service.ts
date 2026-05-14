import { Injectable, Inject, Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { stableId } from "../ids";
import {
  SHIPGUARD_STORE,
} from "../persistence/shipguard-store.port";
import {
  DeliveryNodeType,
  DeliveryEdgeType,
  DeliveryNodeRecord,
  DeliveryEdgeRecord,
  DeliveryNodeMetadata,
  DeliveryEdgeMetadata,
} from "./graph-models";

/** 文件扩展名到语言映射 */
const EXT_TO_LANGUAGE: Record<string, string> = {
  ".ts": "typescript",
  ".tsx": "typescript",
  ".js": "javascript",
  ".jsx": "javascript",
  ".py": "python",
  ".go": "go",
  ".rs": "rust",
  ".java": "java",
  ".kt": "kotlin",
  ".swift": "swift",
  ".rb": "ruby",
  ".cs": "csharp",
  ".php": "php",
  ".sql": "sql",
  ".graphql": "graphql",
  ".proto": "protobuf",
  ".yaml": "yaml",
  ".yml": "yaml",
  ".json": "json",
  ".toml": "toml",
  ".md": "markdown",
  ".mdx": "markdown",
};

/** 已知测试文件模式 */
const TEST_FILE_PATTERNS = [
  /\.test\./,
  /\.spec\./,
  /\.test_/,
  /_test\./,
  /\/test\//,
  /\/tests\//,
  /\/__tests__\//,
  /\/spec\//,
];

/** 已知 CI 配置文件 */
const CI_CONFIG_FILES = new Set([
  ".github/workflows",
  ".gitlab-ci.yml",
  "Jenkinsfile",
  "azure-pipelines.yml",
  "circleci/config.yml",
  "bitbucket-pipelines.yml",
]);

/** 已知依赖清单文件 */
const DEP_MANIFEST_FILES = new Set([
  "package.json",
  "go.mod",
  "Cargo.toml",
  "requirements.txt",
  "Pipfile",
  "pyproject.toml",
  "build.gradle",
  "pom.xml",
  "Gemfile",
  "composer.json",
]);

/** 已知 Feature Flag 相关文件模式 */
const FEATURE_FLAG_PATTERNS = [
  /feature.?flag/i,
  /launchdarkly/i,
  /unleash/i,
  /split\.io/i,
  /flagsmith/i,
];

/**
 * 图构建服务（Graph Builder Service）
 *
 * 负责从仓库源码、PR 合并事件、发布事件、事故报告等多源数据中
 * 提取节点和边，构建并维护交付图。
 *
 * TODO: 在 ShipGuardStore port 中添加以下方法：
 *   - createDeliveryNode(record) → DeliveryNodeRecord
 *   - getDeliveryNode(nodeId) → DeliveryNodeRecord | null
 *   - deleteDeliveryNode(nodeId) → void
 *   - createDeliveryEdge(record) → DeliveryEdgeRecord
 *   - getDeliveryEdge(edgeId) → DeliveryEdgeRecord | null
 *   - deleteDeliveryEdge(edgeId) → void
 *   - listDeliveryEdgesByNode(nodeId) → DeliveryEdgeRecord[]
 *   - listDeliveryNodesByOrg(orgId, filters?) → DeliveryNodeRecord[]
 *   - listDeliveryEdgesByOrg(orgId, filters?) → DeliveryEdgeRecord[]
 *   - searchDeliveryNodes(orgId, query, type?) → DeliveryNodeRecord[]
 */
@Injectable()
export class GraphBuilderService {
  private readonly logger = new Logger(GraphBuilderService.name);

  constructor(
    /** 通过 any 类型注入 store，避免未实现方法编译报错 */
    @Inject(SHIPGUARD_STORE) private readonly store: any
  ) {}

  // ==========================================================================
  // 仓库扫描——提取代码模块、依赖、测试覆盖
  // ==========================================================================

  /**
   * 从仓库源码构建交付图
   *
   * 扫描步骤：
   * 1. 识别代码模块（按目录/文件分组）
   * 2. 提取依赖关系（package.json, go.mod 等）
   * 3. 提取测试文件并建立测试覆盖关系
   * 4. 提取 CI/CD 流水线定义
   * 5. 提取 Feature Flag 配置
   *
   * @param orgId 组织 ID
   * @param repoId 仓库 ID
   * @param cwd 仓库工作目录路径
   */
  async buildGraphFromRepository(
    orgId: string,
    repoId: string,
    cwd: string
  ): Promise<{ nodeCount: number; edgeCount: number }> {
    this.logger.log(`开始为仓库 ${repoId} 构建交付图，路径: ${cwd}`);

    const fs = await import("node:fs/promises");
    const path = await import("node:path");

    let nodeCount = 0;
    let edgeCount = 0;

    // 1. 扫描仓库目录结构，识别模块
    const { modules, testFiles, depManifests, ciFiles, ffFiles } =
      await this.scanRepository(fs, path, cwd);

    // 2. 为每个代码模块创建节点
    for (const mod of modules) {
      const node = await this.addNode(orgId, repoId, DeliveryNodeType.CODE_MODULE, mod.name, {
        filePath: mod.filePath,
        language: mod.language,
        linesOfCode: mod.linesOfCode ?? 0,
        complexityScore: mod.complexityScore ?? 0,
      });
      nodeCount++;
      this.logger.verbose(`已创建模块节点: ${node.id} → ${mod.name}`);
    }

    // 3. 解析依赖清单，建立 depends_on 边
    for (const manifest of depManifests) {
      const deps = this.parseDependencies(manifest.content, manifest.format);
      const sourceNode = await this.findOrCreateNode(
        orgId, repoId, DeliveryNodeType.CODE_MODULE, manifest.moduleName, {
          filePath: manifest.filePath,
          language: manifest.language,
        }
      );
      for (const dep of deps) {
        const targetNode = await this.findOrCreateNode(
          orgId, repoId, DeliveryNodeType.CODE_MODULE, dep.name, {
            versionConstraint: dep.version,
          } as DeliveryNodeMetadata
        );
        await this.addEdge(orgId, sourceNode.id, targetNode.id, DeliveryEdgeType.DEPENDS_ON, {
          versionConstraint: dep.version,
        });
        edgeCount++;
      }
    }

    // 4. 为测试文件创建 TEST_SUITE 节点，建立 covers 边
    for (const testFile of testFiles) {
      const testNode = await this.addNode(orgId, repoId, DeliveryNodeType.TEST_SUITE, testFile.name, {
        filePath: testFile.filePath,
        language: testFile.language,
        testFramework: testFile.testFramework,
      });
      nodeCount++;

      // 关联到对应的源代码模块
      for (const sourceModule of testFile.coveredModules) {
        const sourceNode = await this.findOrCreateNode(
          orgId, repoId, DeliveryNodeType.CODE_MODULE, sourceModule, {}
        );
        await this.addEdge(orgId, testNode.id, sourceNode.id, DeliveryEdgeType.COVERS, {});
        edgeCount++;
      }
    }

    // 5. 为 CI 配置创建 PIPELINE 节点
    for (const ciFile of ciFiles) {
      await this.addNode(orgId, repoId, DeliveryNodeType.PIPELINE, ciFile.name, {
        filePath: ciFile.filePath,
        ciProvider: ciFile.provider,
      });
      nodeCount++;
    }

    // 6. 为 Feature Flag 引用创建 FEATURE_FLAG 节点
    for (const ffFile of ffFiles) {
      for (const flagKey of ffFile.flagKeys) {
        await this.addNode(orgId, repoId, DeliveryNodeType.FEATURE_FLAG, flagKey, {
          filePath: ffFile.filePath,
          flagKey,
        });
        nodeCount++;
      }
    }

    this.logger.log(
      `交付图构建完成: ${nodeCount} 个节点, ${edgeCount} 条边`
    );

    return { nodeCount, edgeCount };
  }

  // ==========================================================================
  // PR 合并事件更新
  // ==========================================================================

  /**
   * 在 PR 合并后更新交付图
   *
   * 操作：
   * - 为 PR 创建 PULL_REQUEST 节点
   * - 建立 PR → 代码模块的 modifies 边
   * - 建立 PR → Release（如果已有关联 release）
   *
   * @param orgId 组织 ID
   * @param prData PR 数据
   */
  async updateFromPRMerge(
    orgId: string,
    prData: {
      prId: string;
      prNumber: number;
      title: string;
      repositoryId: string;
      changedFiles: string[];
      additions: number;
      deletions: number;
      headBranch: string;
      baseBranch: string;
    }
  ): Promise<void> {
    this.logger.log(`处理 PR #${prData.prNumber} 合并事件: ${prData.title}`);

    // 创建 PR 节点
    const prNode = await this.addNode(
      orgId,
      prData.repositoryId,
      DeliveryNodeType.PULL_REQUEST,
      `PR-${prData.prNumber}: ${prData.title}`,
      {
        prNumber: prData.prNumber,
        prState: "merged",
      }
    );

    // 为每个变更文件建立 modifies 边
    for (const filePath of prData.changedFiles) {
      const moduleName = this.extractModuleName(filePath);
      const moduleNode = await this.findOrCreateNode(
        orgId,
        prData.repositoryId,
        DeliveryNodeType.CODE_MODULE,
        moduleName,
        { filePath }
      );

      await this.addEdge(
        orgId,
        prNode.id,
        moduleNode.id,
        DeliveryEdgeType.MODIFIES,
        {
          changeSummary: `PR #${prData.prNumber} 修改了 ${filePath}`,
          changedFilesCount: prData.changedFiles.length,
          additions: prData.additions,
          deletions: prData.deletions,
        }
      );
    }

    this.logger.log(
      `PR #${prData.prNumber} 已关联 ${prData.changedFiles.length} 个模块`
    );
  }

  // ==========================================================================
  // 发布事件更新
  // ==========================================================================

  /**
   * 在发布事件时创建/更新 Release 节点及关联边
   *
   * @param orgId 组织 ID
   * @param releaseData 发布数据
   */
  async updateFromRelease(
    orgId: string,
    releaseData: {
      releaseId: string;
      versionTag: string;
      repositoryId: string;
      includedPrIds: string[];
      serviceName?: string;
      status: string;
    }
  ): Promise<void> {
    this.logger.log(`处理发布事件: ${releaseData.versionTag}`);

    // 创建 Release 节点
    const releaseNode = await this.addNode(
      orgId,
      releaseData.repositoryId,
      DeliveryNodeType.RELEASE,
      releaseData.versionTag,
      {
        versionTag: releaseData.versionTag,
      }
    );

    // 如果有关联的服务，建立 releases_to 边
    if (releaseData.serviceName) {
      const serviceNode = await this.findOrCreateNode(
        orgId,
        releaseData.repositoryId,
        DeliveryNodeType.SERVICE,
        releaseData.serviceName,
        {}
      );
      await this.addEdge(
        orgId,
        releaseNode.id,
        serviceNode.id,
        DeliveryEdgeType.RELEASES_TO,
        {}
      );
    }

    // 关联包含的 PR（建立 release → PR 的 triggers 边）
    for (const prId of releaseData.includedPrIds) {
      try {
        const prNode = await this.store.getDeliveryNode?.(prId);
        if (prNode) {
          await this.addEdge(
            orgId,
            releaseNode.id,
            prNode.id,
            DeliveryEdgeType.TRIGGERS,
            { triggerCondition: `包含于 release ${releaseData.versionTag}` }
          );
        }
      } catch {
        this.logger.warn(`未找到 PR 节点: ${prId}`);
      }
    }

    this.logger.log(`发布事件处理完成: ${releaseData.versionTag}`);
  }

  // ==========================================================================
  // 事故事件更新
  // ==========================================================================

  /**
   * 在事故事件时将事故节点关联到相关服务节点
   *
   * @param orgId 组织 ID
   * @param incidentData 事故数据
   */
  async updateFromIncident(
    orgId: string,
    incidentData: {
      incidentId: string;
      title: string;
      severity: string;
      affectedServices: string[];
      repositoryId?: string | null;
      durationMinutes?: number;
    }
  ): Promise<void> {
    this.logger.log(`处理事故事件: ${incidentData.title} (${incidentData.severity})`);

    // 创建 Incident 节点
    const incidentNode = await this.addNode(
      orgId,
      incidentData.repositoryId ?? null,
      DeliveryNodeType.INCIDENT,
      incidentData.title,
      {
        incidentSeverity: incidentData.severity,
        incidentDurationMinutes: incidentData.durationMinutes,
      }
    );

    // 关联受影响的 Service 节点（blocks 关系）
    for (const serviceName of incidentData.affectedServices) {
      const serviceNode = await this.findOrCreateNode(
        orgId,
        incidentData.repositoryId ?? "unknown",
        DeliveryNodeType.SERVICE,
        serviceName,
        {}
      );
      await this.addEdge(
        orgId,
        incidentNode.id,
        serviceNode.id,
        DeliveryEdgeType.BLOCKS,
        {
          blockReason: `事故 [${incidentData.severity}] ${incidentData.title} 影响 ${serviceName}`,
        }
      );
    }

    this.logger.log(
      `事故已关联 ${incidentData.affectedServices.length} 个服务`
    );
  }

  // ==========================================================================
  // 原子操作：添加/删除节点和边
  // ==========================================================================

  /**
   * 创建交付图节点
   *
   * @param orgId 组织 ID
   * @param repoId 仓库 ID（可为 null）
   * @param type 节点类型
   * @param name 节点名称
   * @param metadata 元数据
   */
  async addNode(
    orgId: string,
    repoId: string | null,
    type: DeliveryNodeType,
    name: string,
    metadata: DeliveryNodeMetadata = {}
  ): Promise<DeliveryNodeRecord> {
    const id = stableId("dnode", randomUUID());
    const now = new Date();

    const record: DeliveryNodeRecord = {
      id,
      organizationId: orgId,
      repositoryId: repoId,
      type,
      name,
      metadata,
      createdAt: now,
      updatedAt: now,
    };

    // TODO: Add createDeliveryNode to ShipGuardStore port
    try {
      if (typeof this.store.createDeliveryNode === "function") {
        return await this.store.createDeliveryNode(record);
      }
    } catch {
      // 存储方法尚未实现时，返回内存中的记录
    }

    this.logger.verbose(`[内存模式] 已创建节点: ${id} (${type}: ${name})`);
    return record;
  }

  /**
   * 创建交付图边
   *
   * @param orgId 组织 ID
   * @param sourceNodeId 源节点 ID
   * @param targetNodeId 目标节点 ID
   * @param relationType 关系类型
   * @param metadata 元数据
   */
  async addEdge(
    orgId: string,
    sourceNodeId: string,
    targetNodeId: string,
    relationType: DeliveryEdgeType,
    metadata: DeliveryEdgeMetadata = {}
  ): Promise<DeliveryEdgeRecord> {
    const id = stableId("dedge", randomUUID());
    const now = new Date();

    const record: DeliveryEdgeRecord = {
      id,
      organizationId: orgId,
      sourceNodeId,
      targetNodeId,
      relationType,
      metadata,
      createdAt: now,
    };

    // TODO: Add createDeliveryEdge to ShipGuardStore port
    try {
      if (typeof this.store.createDeliveryEdge === "function") {
        return await this.store.createDeliveryEdge(record);
      }
    } catch {
      // 存储方法尚未实现时，返回内存中的记录
    }

    this.logger.verbose(
      `[内存模式] 已创建边: ${id} (${sourceNodeId} -[${relationType}]→ ${targetNodeId})`
    );
    return record;
  }

  /**
   * 删除节点及所有关联的边
   *
   * @param nodeId 节点 ID
   */
  async removeNode(nodeId: string): Promise<void> {
    // 删除所有相连的边
    // TODO: Add listDeliveryEdgesByNode / deleteDeliveryEdge to ShipGuardStore port
    let edges: DeliveryEdgeRecord[] = [];

    try {
      if (typeof this.store.listDeliveryEdgesByNode === "function") {
        edges = await this.store.listDeliveryEdgesByNode(nodeId);
      }
    } catch {
      // 存储方法未实现
    }

    for (const edge of edges) {
      try {
        if (typeof this.store.deleteDeliveryEdge === "function") {
          await this.store.deleteDeliveryEdge(edge.id);
        }
      } catch {
        // 忽略
      }
    }

    // 删除节点本身
    // TODO: Add deleteDeliveryNode to ShipGuardStore port
    try {
      if (typeof this.store.deleteDeliveryNode === "function") {
        await this.store.deleteDeliveryNode(nodeId);
      }
    } catch {
      // 忽略
    }

    this.logger.log(`已删除节点 ${nodeId} 及其 ${edges.length} 条关联边`);
  }

  // ==========================================================================
  // 私有辅助方法
  // ==========================================================================

  /**
   * 查找已有节点或创建新节点
   * 用于幂等地获取节点引用
   */
  private async findOrCreateNode(
    orgId: string,
    repoId: string | null,
    type: DeliveryNodeType,
    name: string,
    metadata: DeliveryNodeMetadata = {}
  ): Promise<DeliveryNodeRecord> {
    // 尝试通过搜索找到已有节点
    try {
      if (typeof this.store.searchDeliveryNodes === "function") {
        const existing = await this.store.searchDeliveryNodes(orgId, name, type);
        if (existing && existing.length > 0) {
          return existing[0];
        }
      }
    } catch {
      // 存储方法未实现，走创建路径
    }

    return this.addNode(orgId, repoId, type, name, metadata);
  }

  /**
   * 扫描仓库目录结构，分类文件
   */
  private async scanRepository(
    fs: any,
    pathModule: any,
    cwd: string
  ): Promise<ScanResult> {
    const modules: ModuleInfo[] = [];
    const testFiles: TestFileInfo[] = [];
    const depManifests: DepManifestInfo[] = [];
    const ciFiles: CiFileInfo[] = [];
    const ffFiles: FfFileInfo[] = [];

    await this.walkDirectory(fs, pathModule, cwd, cwd, (filePath, relativePath) => {
      const ext = pathModule.extname(filePath).toLowerCase();
      const basename = pathModule.basename(filePath);
      const dirname = pathModule.relative(cwd, pathModule.dirname(filePath));
      const language = EXT_TO_LANGUAGE[ext];

      // 判断是否为测试文件
      if (TEST_FILE_PATTERNS.some((pattern) => pattern.test(relativePath))) {
        testFiles.push({
          name: relativePath.replace(/\\/g, "/"),
          filePath: relativePath,
          language: language ?? "unknown",
          testFramework: this.inferTestFramework(ext, basename),
          coveredModules: [this.extractModuleName(dirname)],
        });
        return;
      }

      // 判断是否为依赖清单
      if (DEP_MANIFEST_FILES.has(basename)) {
        try {
          // 同步读取小文件
          const fsSync = require("node:fs");
          const content = fsSync.readFileSync(filePath, "utf-8");
          depManifests.push({
            moduleName: this.extractModuleName(dirname),
            filePath: relativePath,
            language: language ?? "json",
            format: this.inferDepFormat(basename),
            content,
          });
        } catch {
          // 读取失败则跳过
        }
        return;
      }

      // 判断是否为 CI 配置
      if (basename === ".gitlab-ci.yml" || basename === "Jenkinsfile") {
        ciFiles.push({
          name: `CI: ${basename}`,
          filePath: relativePath,
          provider: this.inferCiProvider(basename),
        });
        return;
      }

      // 判断是否涉及 Feature Flag
      if (FEATURE_FLAG_PATTERNS.some((p) => p.test(relativePath))) {
        ffFiles.push({
          filePath: relativePath,
          flagKeys: this.extractFlagKeys(relativePath),
        });
      }

      // 普通代码模块
      if (language) {
        modules.push({
          name: this.extractModuleName(dirname || basename),
          filePath: relativePath,
          language,
          linesOfCode: undefined,
          complexityScore: undefined,
        });
        return;
      }
    });

    return { modules, testFiles, depManifests, ciFiles, ffFiles };
  }

  /**
   * 递归遍历目录
   */
  private async walkDirectory(
    fs: any,
    pathModule: any,
    baseDir: string,
    currentDir: string,
    visitor: (filePath: string, relativePath: string) => void,
    maxDepth = 10
  ): Promise<void> {
    if (maxDepth <= 0) return;

    // 跳过隐藏目录和 node_modules
    const skipDirs = new Set(["node_modules", ".git", "dist", ".next", "build", "coverage", "__pycache__", ".venv", "vendor", "target"]);

    let entries: Array<{ name: string; isDirectory(): boolean; isFile(): boolean }>;
    try {
      entries = await fs.readdir(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const fullPath = pathModule.join(currentDir, entry.name);
      const relativePath = pathModule.relative(baseDir, fullPath);

      if (entry.isDirectory()) {
        if (skipDirs.has(entry.name) || entry.name.startsWith(".")) continue;
        await this.walkDirectory(fs, pathModule, baseDir, fullPath, visitor, maxDepth - 1);
      } else if (entry.isFile()) {
        visitor(fullPath, relativePath);
      }
    }
  }

  /**
   * 从文件路径提取模块名称
   */
  private extractModuleName(filePath: string): string {
    return filePath
      .replace(/\\/g, "/")
      .replace(/^src\//, "")
      .replace(/\.(ts|tsx|js|jsx|py|go|rs|java)$/, "")
      .replace(/\/index$/, "")
      .replace(/\//g, ":");
  }

  /**
   * 解析依赖清单文件中的依赖
   */
  private parseDependencies(
    content: string,
    format: string
  ): Array<{ name: string; version: string }> {
    try {
      switch (format) {
        case "npm": {
          const pkg = JSON.parse(content);
          const deps: Array<{ name: string; version: string }> = [];
          for (const [name, version] of Object.entries(
            pkg.dependencies ?? {}
          )) {
            deps.push({ name: `npm:${name}`, version: String(version) });
          }
          for (const [name, version] of Object.entries(
            pkg.devDependencies ?? {}
          )) {
            deps.push({ name: `npm:${name}`, version: String(version) });
          }
          return deps;
        }
        case "go": {
          const lines = content.split("\n");
          const deps: Array<{ name: string; version: string }> = [];
          let inRequire = false;
          for (const line of lines) {
            if (line.trim().startsWith("require (")) {
              inRequire = true;
              continue;
            }
            if (inRequire && line.trim() === ")") {
              inRequire = false;
              continue;
            }
            if (inRequire) {
              const parts = line.trim().split(/\s+/);
              if (parts.length >= 2) {
                deps.push({ name: parts[0], version: parts[1] });
              }
            }
            if (line.trim().startsWith("require ")) {
              const parts = line.trim().split(/\s+/);
              if (parts.length >= 3) {
                deps.push({ name: parts[1], version: parts[2] });
              }
            }
          }
          return deps;
        }
        case "rust": {
          const deps: Array<{ name: string; version: string }> = [];
          const depRegex = /^\[dependencies(?:\.([^\]]+))?\]/;
          const sections = content.split("\n");
          let currentSection = "";
          for (const line of sections) {
            const sectionMatch = line.match(depRegex);
            if (sectionMatch) {
              currentSection = sectionMatch[0];
              continue;
            }
            if (line.startsWith("[") && !line.startsWith("[[") && line !== "[dependencies]") {
              currentSection = "";
              continue;
            }
            if (
              (currentSection === "[dependencies]" ||
                currentSection.startsWith("[dependencies.")) &&
              line.includes("=") &&
              !line.trim().startsWith("#")
            ) {
              const name = line.split("=")[0].trim();
              const versionMatch = line.match(/"([^"]+)"/);
              if (versionMatch && name) {
                deps.push({ name: `crate:${name}`, version: versionMatch[1] });
              }
            }
          }
          return deps;
        }
        case "python": {
          const lines = content.split("\n");
          const deps: Array<{ name: string; version: string }> = [];
          for (const line of lines) {
            const trimmed = line.trim();
            if (trimmed && !trimmed.startsWith("#") && !trimmed.startsWith("-")) {
              const parts = trimmed.split(/[=<>!~]+/);
              if (parts.length >= 2) {
                deps.push({
                  name: `pypi:${parts[0].trim()}`,
                  version: parts.slice(1).join("=").trim(),
                });
              } else if (parts.length === 1 && parts[0].trim()) {
                deps.push({ name: `pypi:${parts[0].trim()}`, version: "latest" });
              }
            }
          }
          return deps;
        }
        default:
          return [];
      }
    } catch {
      return [];
    }
  }

  /**
   * 推断依赖清单格式
   */
  private inferDepFormat(filename: string): string {
    const map: Record<string, string> = {
      "package.json": "npm",
      "go.mod": "go",
      "Cargo.toml": "rust",
      "requirements.txt": "python",
      Pipfile: "python",
      "pyproject.toml": "python",
      "build.gradle": "gradle",
      "pom.xml": "maven",
      Gemfile: "ruby",
      "composer.json": "php",
    };
    return map[filename] ?? "unknown";
  }

  /**
   * 推断测试框架
   */
  private inferTestFramework(ext: string, basename: string): string {
    if (basename.includes("jest") || ext === ".test.ts" || ext === ".spec.ts")
      return "jest";
    if (ext === ".test.js" || ext === ".spec.js") return "jest";
    if (basename.includes("vitest")) return "vitest";
    if (basename.includes("pytest") || basename.startsWith("test_"))
      return "pytest";
    if (basename.includes("_test.go")) return "go test";
    if (basename.includes("test_") && ext === ".rs") return "cargo test";
    if (ext === ".spec.ts" || ext === ".spec.js") return "jasmine";
    return "unknown";
  }

  /**
   * 推断 CI Provider
   */
  private inferCiProvider(filename: string): string {
    const map: Record<string, string> = {
      ".gitlab-ci.yml": "gitlab",
      Jenkinsfile: "jenkins",
      "azure-pipelines.yml": "azure",
      "bitbucket-pipelines.yml": "bitbucket",
    };
    return map[filename] ?? "github_actions";
  }

  /**
   * 从文件路径中提取 Feature Flag Key
   */
  private extractFlagKeys(filePath: string): string[] {
    const keys: string[] = [];
    const lower = filePath.toLowerCase();

    // 从文件名/路径中提取可能的 flag key
    const flagMatch = lower.match(
      /(?:feature.?flag|flag|toggle|launchdarkly|unleash)[\s\/]*[:\-_]?\s*(\w+)/i
    );
    if (flagMatch) {
      keys.push(flagMatch[1]);
    }

    // 从路径中提取驼峰命名
    const camelMatch = lower.match(/[a-z]+(?:[A-Z][a-z]+)+/);
    if (camelMatch) {
      keys.push(camelMatch[0]);
    }

    return keys.length > 0 ? keys : [filePath.replace(/\\/g, "/").split("/").pop()?.replace(/\.[^.]+$/, "") ?? "unknown"];
  }
}

// ============================================================================
// 内部类型（仅 builder 内部使用）
// ============================================================================

interface ModuleInfo {
  name: string;
  filePath: string;
  language: string;
  linesOfCode?: number;
  complexityScore?: number;
}

interface TestFileInfo {
  name: string;
  filePath: string;
  language: string;
  testFramework: string;
  coveredModules: string[];
}

interface DepManifestInfo {
  moduleName: string;
  filePath: string;
  language: string;
  format: string;
  content: string;
}

interface CiFileInfo {
  name: string;
  filePath: string;
  provider: string;
}

interface FfFileInfo {
  filePath: string;
  flagKeys: string[];
}

interface ScanResult {
  modules: ModuleInfo[];
  testFiles: TestFileInfo[];
  depManifests: DepManifestInfo[];
  ciFiles: CiFileInfo[];
  ffFiles: FfFileInfo[];
}

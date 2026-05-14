/**
 * 交付图（Delivery Graph）模型定义
 *
 * 统一建模代码依赖、服务、API契约、DB Schema、Feature Flag、
 * CI/CD、发布、事故、Owner、文档、需求、PR、测试覆盖等交付全链路实体及其关系。
 *
 * TODO: 将 DeliveryNodeType / DeliveryEdgeType 等枚举迁移至 @shipguard/shared
 */

// ============================================================================
// 枚举定义
// ============================================================================

/** 交付图节点类型 —— 涵盖从代码到运维的全链路资产 */
export enum DeliveryNodeType {
  /** 代码模块（文件、包、目录层级） */
  CODE_MODULE = "code_module",
  /** 微服务 / 运行时服务 */
  SERVICE = "service",
  /** OpenAPI / gRPC / GraphQL 契约 */
  API_CONTRACT = "api_contract",
  /** 数据库表、视图、索引 */
  DB_SCHEMA = "db_schema",
  /** Feature Flag / 开关配置 */
  FEATURE_FLAG = "feature_flag",
  /** CI/CD 流水线定义 */
  PIPELINE = "pipeline",
  /** 发布版本 */
  RELEASE = "release",
  /** 生产事故 / 告警 */
  INCIDENT = "incident",
  /** 团队/个人 Owner */
  OWNER = "owner",
  /** 技术文档 / ADR / RFC */
  DOC = "doc",
  /** 产品需求 / Issue */
  REQUIREMENT = "requirement",
  /** Pull Request */
  PULL_REQUEST = "pull_request",
  /** 测试套件 / 覆盖率报告 */
  TEST_SUITE = "test_suite",
}

/** 交付图边类型 —— 表达节点之间的影响、依赖、归属关系 */
export enum DeliveryEdgeType {
  /** A 依赖 B（编译/运行时依赖） */
  DEPENDS_ON = "depends_on",
  /** A 调用 B（RPC/HTTP 调用） */
  CALLS = "calls",
  /** A 修改 B（PR 修改了某个代码模块） */
  MODIFIES = "modifies",
  /** A 拥有 / 负责 B */
  OWNS = "owns",
  /** A 覆盖 B（测试覆盖代码模块） */
  COVERS = "covers",
  /** A 触发 B（流水线触发发布） */
  TRIGGERS = "triggers",
  /** A 阻塞 B（事故阻塞发布） */
  BLOCKS = "blocks",
  /** A 发布到 B（Release 发布到 Service） */
  RELEASES_TO = "releases_to",
}

// ============================================================================
// 记录接口（对应数据库行）
// ============================================================================

/** 交付图节点记录 */
export interface DeliveryNodeRecord {
  /** 节点唯一标识，格式：dnode_<uuid> */
  id: string;
  /** 所属组织 */
  organizationId: string;
  /** 所属仓库（可为空，如组织级 Owner 节点） */
  repositoryId: string | null;
  /** 节点类型 */
  type: DeliveryNodeType;
  /** 人类可读名称，如 "auth-service" / "UserTable" */
  name: string;
  /** 扩展元数据（JSONB），不同 type 携带不同字段 */
  metadata: DeliveryNodeMetadata;
  /** 创建时间 */
  createdAt: Date;
  /** 更新时间 */
  updatedAt: Date;
}

/** 交付图边记录 */
export interface DeliveryEdgeRecord {
  /** 边唯一标识，格式：dedge_<uuid> */
  id: string;
  /** 所属组织 */
  organizationId: string;
  /** 源节点 ID */
  sourceNodeId: string;
  /** 目标节点 ID */
  targetNodeId: string;
  /** 关系类型 */
  relationType: DeliveryEdgeType;
  /** 扩展元数据（JSONB） */
  metadata: DeliveryEdgeMetadata;
  /** 创建时间 */
  createdAt: Date;
}

// ============================================================================
// 元数据类型
// ============================================================================

/** 节点/边的通用元数据 —— 具体字段随 type 变化 */
export interface DeliveryNodeMetadata {
  /** 文件路径（code_module 类型） */
  filePath?: string;
  /** 编程语言 */
  language?: string;
  /** 代码行数 */
  linesOfCode?: number;
  /** 复杂度评分 */
  complexityScore?: number;
  /** 服务端点 URL（service 类型） */
  endpoint?: string;
  /** API 契约规范版本（api_contract 类型） */
  specVersion?: string;
  /** 数据库表名（db_schema 类型） */
  tableName?: string;
  /** Feature Flag Key */
  flagKey?: string;
  /** CI/CD Provider 名称 */
  ciProvider?: string;
  /** 版本标签（release 类型） */
  versionTag?: string;
  /** 事故严重级别：P0/P1/P2/P3 */
  incidentSeverity?: string;
  /** 事故持续时间（分钟） */
  incidentDurationMinutes?: number;
  /** Owner 邮箱 */
  ownerEmail?: string;
  /** Owner GitHub 用户名 */
  ownerGithubLogin?: string;
  /** 团队名称 */
  teamName?: string;
  /** PR 编号 */
  prNumber?: number;
  /** PR 状态 */
  prState?: string;
  /** 测试覆盖率百分比 */
  coveragePercent?: number;
  /** 测试框架名称 */
  testFramework?: string;
  /** SLA 目标（如 "99.9"） */
  slaTarget?: string;
  /** 合规标准列表 */
  complianceStandards?: string[];
  /** 任意扩展字段 */
  [key: string]: unknown;
}

/** 边的元数据 */
export interface DeliveryEdgeMetadata {
  /** 依赖版本约束（depends_on / calls） */
  versionConstraint?: string;
  /** 变更摘要（modifies 类型） */
  changeSummary?: string;
  /** 变更文件数 */
  changedFilesCount?: number;
  /** 新增行数 */
  additions?: number;
  /** 删除行数 */
  deletions?: number;
  /** 测试通过状态 */
  testsPassed?: boolean;
  /** 触发条件（triggers 类型） */
  triggerCondition?: string;
  /** 阻塞原因（blocks 类型） */
  blockReason?: string;
  /** 任意扩展字段 */
  [key: string]: unknown;
}

// ============================================================================
// 查询结果类型
// ============================================================================

/** 影响分析结果 */
export interface ImpactAnalysisResult {
  /** 受影响节点列表（含关系的摘要信息） */
  affectedNodes: AffectedNode[];
  /** 受影响的边列表 */
  affectedEdges: AffectedEdge[];
  /** 关键路径：从起始节点到最远端节点的最长路径 */
  criticalPath: string[];
  /** 爆炸半径信息 */
  blastRadius: BlastRadius;
}

/** 受影响节点 */
export interface AffectedNode {
  /** 节点记录 */
  node: DeliveryNodeRecord;
  /** 距起始节点的跳数 */
  depth: number;
  /** 影响方向：upstream（上游）/ downstream（下游） */
  direction: "upstream" | "downstream";
  /** 从起始节点到该节点的路径 */
  path: string[];
}

/** 受影响边 */
export interface AffectedEdge {
  /** 边记录 */
  edge: DeliveryEdgeRecord;
  /** 距起始节点的跳数 */
  depth: number;
}

/** 爆炸半径 */
export interface BlastRadius {
  /** 直接依赖节点数（第1层） */
  directCount: number;
  /** 间接依赖节点数（第2层及以上） */
  transitiveCount: number;
  /** 总受影响节点数 */
  totalCount: number;
  /** 按类型分组的受影响节点数 */
  byType: Record<string, number>;
  /** 风险评分（0-100，越高风险越大） */
  riskScore: number;
}

// ============================================================================
// API 输入/输出类型
// ============================================================================

/** 子图查询过滤器 */
export interface SubgraphFilter {
  /** 按节点类型过滤 */
  nodeTypes?: DeliveryNodeType[];
  /** 按边类型过滤 */
  edgeTypes?: DeliveryEdgeType[];
  /** 最大遍历深度 */
  maxDepth?: number;
  /** 排除的节点 ID 列表 */
  excludeNodeIds?: string[];
}

/** 搜索节点请求参数 */
export interface NodeSearchParams {
  /** 搜索关键词 */
  query: string;
  /** 按类型过滤（可选） */
  type?: DeliveryNodeType;
  /** 分页：游标 */
  cursor?: string;
  /** 分页：每页大小 */
  limit?: number;
}

/** 影响分析请求参数 */
export interface ImpactAnalysisParams {
  /** 起始节点 ID */
  fromNodeId: string;
  /** 遍历方向 */
  direction: "upstream" | "downstream" | "both";
  /** 最大遍历深度（默认 3） */
  maxDepth?: number;
}

/** 图重建输入 */
export interface RebuildGraphInput {
  /** 仓库路径（可选，不提供则使用默认工作目录） */
  cwd?: string;
}

/**
 * 交付图（Delivery Graph）模型定义（已迁移至 @shipguard/shared）
 * 本文件保留为兼容性重导出，所有类型实际定义在 @shipguard/shared 中
 */

export {
  // 枚举
  DeliveryNodeType,
  DeliveryEdgeType,
  // 记录
  type DeliveryNodeRecord,
  type DeliveryEdgeRecord,
  // 元数据
  type DeliveryNodeMetadata,
  type DeliveryEdgeMetadata,
  // 查询结果
  type ImpactAnalysisResult,
  type AffectedNode,
  type AffectedEdge,
  type BlastRadius,
  // API 输入/输出
  type SubgraphFilter,
  type NodeSearchParams,
  type ImpactAnalysisParams,
  type RebuildGraphInput,
} from "@shipguard/shared";

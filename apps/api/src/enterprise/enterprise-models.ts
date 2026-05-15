// ============================================================
// 企业级治理模块 - 类型定义（已迁移至 @shipguard/shared）
// 本文件保留为兼容性重导出，所有类型实际定义在 @shipguard/shared 中
// ============================================================

export {
  // SSO
  type SSOProvider,
  type SSOConfig,
  type SSOCallbackResult,
  type ConfigureSSORequest,
  type SSOLoginResponse,
  // SCIM
  type SCIMUser,
  type SCIMCreateUserRequest,
  type SCIMUpdateUserRequest,
  type SCIMListResponse,
  SCIM_SCHEMAS,
  type SCIMErrorResponse,
  // 权限
  type FineGrainedPermission,
  ALL_FINE_GRAINED_PERMISSIONS,
  PERMISSION_GROUPS,
  // 角色
  type CustomRole,
  type CreateCustomRoleRequest,
  type UpdateCustomRoleRequest,
  type RoleAssignment,
  type BuiltInRoleDefinition,
  BUILT_IN_ROLES,
  // LLM
  type LLMProviderConfig,
  type CreateLLMConfigRequest,
  type LLMProviderInfo,
  LLM_PROVIDERS,
  // 数据驻留
  type DataRegion,
  type DataResidencyConfig,
  type UpdateDataResidencyRequest,
  // 合规
  type ComplianceReportType,
  type ControlAssessment,
  type ControlEvaluation,
  type ComplianceScore,
  type ComplianceReport,
  type GenerateComplianceReportRequest,
  // 审计
  type AuditExportFormat,
  type AuditExportFilters,
  type AuditStats,
  type AuditLogExportEntry,
} from "@shipguard/shared";

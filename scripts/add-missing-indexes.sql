-- ============================================================================
-- ShipGuard-Agent: 缺失数据库索引补充 SQL
-- 目标: 为高频查询路径添加数据库索引，提升查询性能
-- 执行方式:
--   docker exec shipguard_postgres psql -U postgres -d shipguard -f /path/to/this/file.sql
--   或:
--   docker exec shipguard_postgres psql -U postgres -d shipguard -c "$(cat this-file.sql)"
-- 
-- 设计依据:
--   1. prisma/schema.prisma 中已有的 @@index / @@unique 注解
--   2. prisma-shipguard-store.ts 中 findMany / findFirst 查询的 where 条件
--   3. Prisma 迁移文件中已创建的历史索引（避免重复）
--   4. PostgreSQL 实际表名（@@map 映射后的 snake_case 名）
-- ============================================================================

BEGIN;

-- --------------------------------------------------------------------------
-- 1. users.email — 唯一索引
--    查询: getUserByEmail() 使用 findFirst({ where: { email } })
--    当前: 该字段无任何索引，全表扫描
--    影响: 每次 OAuth 登录 / 用户查找都触发 seq scan
-- --------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS "users_email_idx"
    ON "users" ("email");

-- --------------------------------------------------------------------------
-- 2. audit_logs.created_at DESC — 降序索引
--    查询: listAuditLogs() 按 createdAt DESC 排序 + 游标分页 (lt cursor)
--    当前: audit_logs 表无任何索引 (schema 中无 @@index 注解)
--    影响: 审计日志列表查询每次全表扫描
-- --------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS "audit_logs_created_at_idx"
    ON "audit_logs" ("created_at" DESC);

-- --------------------------------------------------------------------------
-- 3. webhook_events.organization_id — 组织范围过滤
--    查询: 按组织筛选 webhook 事件(未来需求) + 多租户场景
--    当前: 仅有 delivery_id 唯一索引，无 organization_id 索引
--    影响: 按组织查询 webhook 事件时全表扫描
-- --------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS "webhook_events_organization_id_idx"
    ON "webhook_events" ("organization_id");

-- --------------------------------------------------------------------------
-- 4. report_feedback.created_at DESC — 降序索引
--    查询: getPilotFeedbackSummary() 按 createdAt >= since 过滤
--    当前: 仅有 organization_id 和 analysis_report_id 索引
--    影响: 时间范围查询(如统计窗口)未利用索引
-- --------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS "report_feedback_created_at_idx"
    ON "report_feedback" ("created_at" DESC);

-- --------------------------------------------------------------------------
-- 5. analysis_reports.generated_at DESC — 降序索引
--    查询:
--      - listAnalysisReports() 按 generatedAt DESC 排序 + 游标分页 (lt cursor)
--      - getLatestAnalysisReportByPullRequest() 按 generatedAt DESC 取最新
--      - getRiskSummary() / getFindingBreakdown() / getValueReport() 按 generatedAt >= since 过滤
--    当前: 仅有 organization_id、repository_id+head_sha、pull_request_id+head_sha 索引
--    影响: 这是最频繁的查询路径之一，缺少此索引导致 seq scan  + 反向扫描
-- --------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS "analysis_reports_generated_at_idx"
    ON "analysis_reports" ("generated_at" DESC);

-- --------------------------------------------------------------------------
-- 6a. analysis_jobs (organization_id, status) — 复合索引
--    查询: 按组织 + 状态筛选分析任务 (如: 列出某组织所有 running 任务)
--    当前: 仅有 pull_request_id+status 和 pull_request_id+head_sha 索引，
--          无 organization_id 索引，无法高效按组织过滤
--    影响: 组织级别的任务列表查询全表扫描
-- --------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS "analysis_jobs_organization_id_status_idx"
    ON "analysis_jobs" ("organization_id", "status");

-- --------------------------------------------------------------------------
-- 6b. analysis_reports (organization_id, risk_level) — 复合索引
--    注意: AnalysisReport 模型无 status 字段，使用 risk_level 代替
--    查询: listAnalysisReports() 按 organizationId + riskLevel 联合过滤
--    当前: 仅有 organization_id 单列索引，联合过滤时仍需额外扫描
--    影响: 报告列表按风险等级筛选时未充分利用索引
-- --------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS "analysis_reports_organization_id_risk_level_idx"
    ON "analysis_reports" ("organization_id", "risk_level");

-- --------------------------------------------------------------------------
-- 6c. agent_tasks (organization_id, status) — 复合索引
--    查询: listAgentTasksByOrg() 按组织过滤(当前无 status 联合过滤，未来需求)
--    当前: organization_id 单列索引已存在，但联合 status 可优化组织+状态查询
--    影响: 未来按组织展示各状态任务数量/列表时可利用此索引
-- --------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS "agent_tasks_organization_id_status_idx"
    ON "agent_tasks" ("organization_id", "status");

-- --------------------------------------------------------------------------
-- 7. agent_tasks.status — 单列状态索引
--    查询: createAgentTask() 中 status IN ('queued','running','completed') 过滤
--    当前: 无 status 单列索引
--    影响: 按状态筛选活跃任务(去重检查)时 seq scan
-- --------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS "agent_tasks_status_idx"
    ON "agent_tasks" ("status");

-- --------------------------------------------------------------------------
-- 8. analysis_reports.findings — GIN 索引 (JSONB 路径查询)
--    说明: Finding 不是独立表，findings 是 AnalysisReport 中的 JSONB 列
--         每个元素包含 severity/file_path/category 等字段
--    查询: listAnalysisReports() 使用 path: "$[*].severity" + array_contains
--          (Prisma 翻译为 jsonb_path_exists / @? 查询)
--    当前: findings 列无任何索引
--    影响: 按 finding severity 筛选报告时 jsonb 解包全表扫描
-- --------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS "analysis_reports_findings_gin_idx"
    ON "analysis_reports" USING GIN ("findings" jsonb_path_ops);

-- --------------------------------------------------------------------------
-- 9. notification_configs.organization_id — 组织范围索引
--    说明: notification_configs 表存在于数据库中(由 notification-config.controller.ts
--          通过 prisma.$queryRaw / raw 访问创建)，但未在 schema.prisma 中定义
--    查询: loadConfig() 通过 findUnique({ where: { organization_id } })
--    当前: 无索引（该表完全不在 Prisma schema 管理范围内）
--    影响: 每次加载通知配置都 seq scan
--    TODO: 如果表不存在则跳过 (使用 DO 块进行条件检查)
-- --------------------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_tables
        WHERE schemaname = 'public' AND tablename = 'notification_configs'
    ) THEN
        EXECUTE 'CREATE INDEX IF NOT EXISTS notification_configs_organization_id_idx
                 ON notification_configs (organization_id)';
    END IF;
END $$;

-- --------------------------------------------------------------------------
-- 10. FeatureFlag 相关索引
--     说明: schema 中无 FeatureFlag 模型，仅有 FeatureFlagConfig
--     FeatureFlagConfig 已有 organization_id 单列索引
--     无 "key" 列 — 如未来新增 FeatureFlag 模型，届时再补充索引
--     SKIPPED: 当前无可对应的 key 字段
-- --------------------------------------------------------------------------

COMMIT;

-- ============================================================================
-- 索引补充说明汇总
-- ============================================================================
-- | # | 表名                   | 索引列                     | 类型      | 驱动查询                              |
-- |---|------------------------|----------------------------|-----------|---------------------------------------|
-- | 1 | users                  | email (UNIQUE)             | BTREE     | getUserByEmail()                      |
-- | 2 | audit_logs             | created_at DESC            | BTREE     | listAuditLogs() 排序+游标分页         |
-- | 3 | webhook_events         | organization_id            | BTREE     | 多租户 webhook 事件筛选               |
-- | 4 | report_feedback        | created_at DESC            | BTREE     | getPilotFeedbackSummary() 时间过滤    |
-- | 5 | analysis_reports       | generated_at DESC          | BTREE     | 报告列表排序/游标分页/统计窗口        |
-- | 6a| analysis_jobs          | (org_id, status)           | BTREE     | 组织+状态联合过滤                     |
-- | 6b| analysis_reports       | (org_id, risk_level)       | BTREE     | listAnalysisReports() 风险等级过滤    |
-- | 6c| agent_tasks            | (org_id, status)           | BTREE     | listAgentTasksByOrg() 组织+状态       |
-- | 7 | agent_tasks            | status                     | BTREE     | createAgentTask() 活跃状态过滤        |
-- | 8 | analysis_reports       | findings (GIN jsonb_path)  | GIN       | finding severity JSON路径查询         |
-- | 9 | notification_configs   | organization_id            | BTREE     | loadConfig() 条件检查(表存在时)       |
-- |10 | SKIPPED                | FeatureFlag 无 key 列      | —         | 无对应查询路径                        |
-- ============================================================================

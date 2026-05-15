-- ============================================================================
-- Migration: Add ON DELETE CASCADE / SET NULL to all foreign key constraints
-- Generated: 2026-05-15
-- Usage: docker exec -i shipguard_postgres psql -U shipguard -d shipguard < this_file.sql
-- ============================================================================

-- WARNING: This script drops and recreates ALL foreign key constraints.
-- It is idempotent: running it multiple times is safe.

DO $$
DECLARE
    rec RECORD;
    v_sql TEXT;
BEGIN
    RAISE NOTICE 'Starting FK constraint rebuild...';

    -- Loop through all FK constraints in the current schema
    FOR rec IN
        SELECT
            tc.table_schema,
            tc.table_name,
            kcu.column_name,
            ccu.table_schema AS foreign_table_schema,
            ccu.table_name  AS foreign_table_name,
            ccu.column_name AS foreign_column_name,
            tc.constraint_name
        FROM information_schema.table_constraints AS tc
        JOIN information_schema.key_column_usage AS kcu
            ON tc.constraint_name = kcu.constraint_name
            AND tc.table_schema = kcu.table_schema
        JOIN information_schema.constraint_column_usage AS ccu
            ON ccu.constraint_name = tc.constraint_name
            AND ccu.table_schema = tc.table_schema
        WHERE tc.constraint_type = 'FOREIGN KEY'
          AND tc.table_schema = 'public'
        ORDER BY tc.table_name, kcu.column_name
    LOOP
        RAISE NOTICE 'Dropping FK: %.% -> %.% (constraint: %)',
            rec.table_name, rec.column_name,
            rec.foreign_table_name, rec.foreign_column_name,
            rec.constraint_name;

        -- Drop existing constraint
        EXECUTE format('ALTER TABLE %I.%I DROP CONSTRAINT %I',
            rec.table_schema, rec.table_name, rec.constraint_name);

        RAISE NOTICE '  Dropped.';
    END LOOP;

    RAISE NOTICE 'All FK constraints dropped. Rebuilding with ON DELETE rules...';
END $$;

-- ============================================================================
-- Rebuild all FK constraints with proper ON DELETE rules
-- ============================================================================

-- ---------------------------------------------------------------------------
-- organization_members
-- ---------------------------------------------------------------------------
ALTER TABLE organization_members
    ADD CONSTRAINT organization_members_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE organization_members
    ADD CONSTRAINT organization_members_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- rules
-- ---------------------------------------------------------------------------
ALTER TABLE rules
    ADD CONSTRAINT rules_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- rule_versions
-- ---------------------------------------------------------------------------
ALTER TABLE rule_versions
    ADD CONSTRAINT rule_versions_rule_id_fkey
    FOREIGN KEY (rule_id) REFERENCES rules(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- github_installations
-- ---------------------------------------------------------------------------
ALTER TABLE github_installations
    ADD CONSTRAINT github_installations_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- repositories
-- ---------------------------------------------------------------------------
ALTER TABLE repositories
    ADD CONSTRAINT repositories_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE repositories
    ADD CONSTRAINT repositories_github_installation_id_fkey
    FOREIGN KEY (github_installation_id) REFERENCES github_installations(id) ON DELETE SET NULL;

-- ---------------------------------------------------------------------------
-- pull_requests
-- ---------------------------------------------------------------------------
ALTER TABLE pull_requests
    ADD CONSTRAINT pull_requests_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE pull_requests
    ADD CONSTRAINT pull_requests_repository_id_fkey
    FOREIGN KEY (repository_id) REFERENCES repositories(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- analysis_jobs
-- ---------------------------------------------------------------------------
ALTER TABLE analysis_jobs
    ADD CONSTRAINT analysis_jobs_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE analysis_jobs
    ADD CONSTRAINT analysis_jobs_repository_id_fkey
    FOREIGN KEY (repository_id) REFERENCES repositories(id) ON DELETE CASCADE;

ALTER TABLE analysis_jobs
    ADD CONSTRAINT analysis_jobs_pull_request_id_fkey
    FOREIGN KEY (pull_request_id) REFERENCES pull_requests(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- pull_request_contexts
-- ---------------------------------------------------------------------------
ALTER TABLE pull_request_contexts
    ADD CONSTRAINT pull_request_contexts_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE pull_request_contexts
    ADD CONSTRAINT pull_request_contexts_repository_id_fkey
    FOREIGN KEY (repository_id) REFERENCES repositories(id) ON DELETE CASCADE;

ALTER TABLE pull_request_contexts
    ADD CONSTRAINT pull_request_contexts_pull_request_id_fkey
    FOREIGN KEY (pull_request_id) REFERENCES pull_requests(id) ON DELETE CASCADE;

ALTER TABLE pull_request_contexts
    ADD CONSTRAINT pull_request_contexts_analysis_job_id_fkey
    FOREIGN KEY (analysis_job_id) REFERENCES analysis_jobs(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- analysis_reports
-- ---------------------------------------------------------------------------
ALTER TABLE analysis_reports
    ADD CONSTRAINT analysis_reports_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE analysis_reports
    ADD CONSTRAINT analysis_reports_repository_id_fkey
    FOREIGN KEY (repository_id) REFERENCES repositories(id) ON DELETE CASCADE;

ALTER TABLE analysis_reports
    ADD CONSTRAINT analysis_reports_pull_request_id_fkey
    FOREIGN KEY (pull_request_id) REFERENCES pull_requests(id) ON DELETE CASCADE;

ALTER TABLE analysis_reports
    ADD CONSTRAINT analysis_reports_analysis_job_id_fkey
    FOREIGN KEY (analysis_job_id) REFERENCES analysis_jobs(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- github_check_runs
-- ---------------------------------------------------------------------------
ALTER TABLE github_check_runs
    ADD CONSTRAINT github_check_runs_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE github_check_runs
    ADD CONSTRAINT github_check_runs_repository_id_fkey
    FOREIGN KEY (repository_id) REFERENCES repositories(id) ON DELETE CASCADE;

ALTER TABLE github_check_runs
    ADD CONSTRAINT github_check_runs_pull_request_id_fkey
    FOREIGN KEY (pull_request_id) REFERENCES pull_requests(id) ON DELETE CASCADE;

ALTER TABLE github_check_runs
    ADD CONSTRAINT github_check_runs_analysis_job_id_fkey
    FOREIGN KEY (analysis_job_id) REFERENCES analysis_jobs(id) ON DELETE CASCADE;

ALTER TABLE github_check_runs
    ADD CONSTRAINT github_check_runs_analysis_report_id_fkey
    FOREIGN KEY (analysis_report_id) REFERENCES analysis_reports(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- pull_request_change_graphs
-- ---------------------------------------------------------------------------
ALTER TABLE pull_request_change_graphs
    ADD CONSTRAINT pull_request_change_graphs_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE pull_request_change_graphs
    ADD CONSTRAINT pull_request_change_graphs_repository_id_fkey
    FOREIGN KEY (repository_id) REFERENCES repositories(id) ON DELETE CASCADE;

ALTER TABLE pull_request_change_graphs
    ADD CONSTRAINT pull_request_change_graphs_pull_request_id_fkey
    FOREIGN KEY (pull_request_id) REFERENCES pull_requests(id) ON DELETE CASCADE;

ALTER TABLE pull_request_change_graphs
    ADD CONSTRAINT pull_request_change_graphs_analysis_job_id_fkey
    FOREIGN KEY (analysis_job_id) REFERENCES analysis_jobs(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- report_feedback
-- ---------------------------------------------------------------------------
ALTER TABLE report_feedback
    ADD CONSTRAINT report_feedback_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE report_feedback
    ADD CONSTRAINT report_feedback_repository_id_fkey
    FOREIGN KEY (repository_id) REFERENCES repositories(id) ON DELETE CASCADE;

ALTER TABLE report_feedback
    ADD CONSTRAINT report_feedback_pull_request_id_fkey
    FOREIGN KEY (pull_request_id) REFERENCES pull_requests(id) ON DELETE CASCADE;

ALTER TABLE report_feedback
    ADD CONSTRAINT report_feedback_analysis_report_id_fkey
    FOREIGN KEY (analysis_report_id) REFERENCES analysis_reports(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- external_agents
-- ---------------------------------------------------------------------------
ALTER TABLE external_agents
    ADD CONSTRAINT external_agents_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- agent_tasks
-- ---------------------------------------------------------------------------
ALTER TABLE agent_tasks
    ADD CONSTRAINT agent_tasks_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE agent_tasks
    ADD CONSTRAINT agent_tasks_repository_id_fkey
    FOREIGN KEY (repository_id) REFERENCES repositories(id) ON DELETE CASCADE;

ALTER TABLE agent_tasks
    ADD CONSTRAINT agent_tasks_pull_request_id_fkey
    FOREIGN KEY (pull_request_id) REFERENCES pull_requests(id) ON DELETE CASCADE;

ALTER TABLE agent_tasks
    ADD CONSTRAINT agent_tasks_analysis_report_id_fkey
    FOREIGN KEY (analysis_report_id) REFERENCES analysis_reports(id) ON DELETE CASCADE;

ALTER TABLE agent_tasks
    ADD CONSTRAINT agent_tasks_external_agent_id_fkey
    FOREIGN KEY (external_agent_id) REFERENCES external_agents(id) ON DELETE SET NULL;

-- ---------------------------------------------------------------------------
-- agent_patches
-- ---------------------------------------------------------------------------
ALTER TABLE agent_patches
    ADD CONSTRAINT agent_patches_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE agent_patches
    ADD CONSTRAINT agent_patches_repository_id_fkey
    FOREIGN KEY (repository_id) REFERENCES repositories(id) ON DELETE CASCADE;

ALTER TABLE agent_patches
    ADD CONSTRAINT agent_patches_pull_request_id_fkey
    FOREIGN KEY (pull_request_id) REFERENCES pull_requests(id) ON DELETE CASCADE;

ALTER TABLE agent_patches
    ADD CONSTRAINT agent_patches_analysis_report_id_fkey
    FOREIGN KEY (analysis_report_id) REFERENCES analysis_reports(id) ON DELETE CASCADE;

ALTER TABLE agent_patches
    ADD CONSTRAINT agent_patches_agent_task_id_fkey
    FOREIGN KEY (agent_task_id) REFERENCES agent_tasks(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- agent_action_logs
-- ---------------------------------------------------------------------------
ALTER TABLE agent_action_logs
    ADD CONSTRAINT agent_action_logs_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE agent_action_logs
    ADD CONSTRAINT agent_action_logs_repository_id_fkey
    FOREIGN KEY (repository_id) REFERENCES repositories(id) ON DELETE CASCADE;

ALTER TABLE agent_action_logs
    ADD CONSTRAINT agent_action_logs_pull_request_id_fkey
    FOREIGN KEY (pull_request_id) REFERENCES pull_requests(id) ON DELETE CASCADE;

ALTER TABLE agent_action_logs
    ADD CONSTRAINT agent_action_logs_agent_task_id_fkey
    FOREIGN KEY (agent_task_id) REFERENCES agent_tasks(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- sandbox_runs
-- ---------------------------------------------------------------------------
ALTER TABLE sandbox_runs
    ADD CONSTRAINT sandbox_runs_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE sandbox_runs
    ADD CONSTRAINT sandbox_runs_repository_id_fkey
    FOREIGN KEY (repository_id) REFERENCES repositories(id) ON DELETE CASCADE;

ALTER TABLE sandbox_runs
    ADD CONSTRAINT sandbox_runs_pull_request_id_fkey
    FOREIGN KEY (pull_request_id) REFERENCES pull_requests(id) ON DELETE CASCADE;

ALTER TABLE sandbox_runs
    ADD CONSTRAINT sandbox_runs_analysis_report_id_fkey
    FOREIGN KEY (analysis_report_id) REFERENCES analysis_reports(id) ON DELETE CASCADE;

ALTER TABLE sandbox_runs
    ADD CONSTRAINT sandbox_runs_agent_task_id_fkey
    FOREIGN KEY (agent_task_id) REFERENCES agent_tasks(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- audit_logs
-- ---------------------------------------------------------------------------
ALTER TABLE audit_logs
    ADD CONSTRAINT audit_logs_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- team_memories
-- ---------------------------------------------------------------------------
ALTER TABLE team_memories
    ADD CONSTRAINT team_memories_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- team_memory_versions
-- ---------------------------------------------------------------------------
ALTER TABLE team_memory_versions
    ADD CONSTRAINT team_memory_versions_memory_id_fkey
    FOREIGN KEY (memory_id) REFERENCES team_memories(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- finding_feedbacks
-- ---------------------------------------------------------------------------
ALTER TABLE finding_feedbacks
    ADD CONSTRAINT finding_feedbacks_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- report_sessions
-- ---------------------------------------------------------------------------
ALTER TABLE report_sessions
    ADD CONSTRAINT report_sessions_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE report_sessions
    ADD CONSTRAINT report_sessions_analysis_report_id_fkey
    FOREIGN KEY (analysis_report_id) REFERENCES analysis_reports(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- engineering_plans
-- ---------------------------------------------------------------------------
ALTER TABLE engineering_plans
    ADD CONSTRAINT engineering_plans_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE engineering_plans
    ADD CONSTRAINT engineering_plans_repository_id_fkey
    FOREIGN KEY (repository_id) REFERENCES repositories(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- releases
-- ---------------------------------------------------------------------------
ALTER TABLE releases
    ADD CONSTRAINT releases_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE releases
    ADD CONSTRAINT releases_repository_id_fkey
    FOREIGN KEY (repository_id) REFERENCES repositories(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- release_reports
-- ---------------------------------------------------------------------------
ALTER TABLE release_reports
    ADD CONSTRAINT release_reports_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE release_reports
    ADD CONSTRAINT release_reports_repository_id_fkey
    FOREIGN KEY (repository_id) REFERENCES repositories(id) ON DELETE CASCADE;

ALTER TABLE release_reports
    ADD CONSTRAINT release_reports_release_id_fkey
    FOREIGN KEY (release_id) REFERENCES releases(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- rollout_plans
-- ---------------------------------------------------------------------------
ALTER TABLE rollout_plans
    ADD CONSTRAINT rollout_plans_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE rollout_plans
    ADD CONSTRAINT rollout_plans_repository_id_fkey
    FOREIGN KEY (repository_id) REFERENCES repositories(id) ON DELETE CASCADE;

ALTER TABLE rollout_plans
    ADD CONSTRAINT rollout_plans_release_id_fkey
    FOREIGN KEY (release_id) REFERENCES releases(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- feature_flag_configs
-- ---------------------------------------------------------------------------
ALTER TABLE feature_flag_configs
    ADD CONSTRAINT feature_flag_configs_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- rollback_plans
-- ---------------------------------------------------------------------------
ALTER TABLE rollback_plans
    ADD CONSTRAINT rollback_plans_release_id_fkey
    FOREIGN KEY (release_id) REFERENCES releases(id) ON DELETE CASCADE;

ALTER TABLE rollback_plans
    ADD CONSTRAINT rollback_plans_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- monitoring_plans
-- ---------------------------------------------------------------------------
ALTER TABLE monitoring_plans
    ADD CONSTRAINT monitoring_plans_release_report_id_fkey
    FOREIGN KEY (release_report_id) REFERENCES release_reports(id) ON DELETE CASCADE;

ALTER TABLE monitoring_plans
    ADD CONSTRAINT monitoring_plans_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- auto_fix_runs
-- ---------------------------------------------------------------------------
ALTER TABLE auto_fix_runs
    ADD CONSTRAINT auto_fix_runs_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- test_generation_runs
-- ---------------------------------------------------------------------------
ALTER TABLE test_generation_runs
    ADD CONSTRAINT test_generation_runs_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- debt_radar_snapshots
-- ---------------------------------------------------------------------------
ALTER TABLE debt_radar_snapshots
    ADD CONSTRAINT debt_radar_snapshots_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE debt_radar_snapshots
    ADD CONSTRAINT debt_radar_snapshots_repository_id_fkey
    FOREIGN KEY (repository_id) REFERENCES repositories(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- dependency_scan_runs
-- ---------------------------------------------------------------------------
ALTER TABLE dependency_scan_runs
    ADD CONSTRAINT dependency_scan_runs_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE dependency_scan_runs
    ADD CONSTRAINT dependency_scan_runs_repository_id_fkey
    FOREIGN KEY (repository_id) REFERENCES repositories(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- refactor_plans
-- ---------------------------------------------------------------------------
ALTER TABLE refactor_plans
    ADD CONSTRAINT refactor_plans_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE refactor_plans
    ADD CONSTRAINT refactor_plans_repository_id_fkey
    FOREIGN KEY (repository_id) REFERENCES repositories(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- policy_rules
-- ---------------------------------------------------------------------------
ALTER TABLE policy_rules
    ADD CONSTRAINT policy_rules_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- bug_fix_runs
-- ---------------------------------------------------------------------------
ALTER TABLE bug_fix_runs
    ADD CONSTRAINT bug_fix_runs_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE bug_fix_runs
    ADD CONSTRAINT bug_fix_runs_repository_id_fkey
    FOREIGN KEY (repository_id) REFERENCES repositories(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- delivery_nodes
-- ---------------------------------------------------------------------------
ALTER TABLE delivery_nodes
    ADD CONSTRAINT delivery_nodes_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE delivery_nodes
    ADD CONSTRAINT delivery_nodes_repository_id_fkey
    FOREIGN KEY (repository_id) REFERENCES repositories(id) ON DELETE SET NULL;

-- ---------------------------------------------------------------------------
-- delivery_edges
-- ---------------------------------------------------------------------------
ALTER TABLE delivery_edges
    ADD CONSTRAINT delivery_edges_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE delivery_edges
    ADD CONSTRAINT delivery_edges_source_node_id_fkey
    FOREIGN KEY (source_node_id) REFERENCES delivery_nodes(id) ON DELETE CASCADE;

ALTER TABLE delivery_edges
    ADD CONSTRAINT delivery_edges_target_node_id_fkey
    FOREIGN KEY (target_node_id) REFERENCES delivery_nodes(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- policies
-- ---------------------------------------------------------------------------
ALTER TABLE policies
    ADD CONSTRAINT policies_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- sso_configs
-- ---------------------------------------------------------------------------
ALTER TABLE sso_configs
    ADD CONSTRAINT sso_configs_org_id_fkey
    FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- custom_roles
-- ---------------------------------------------------------------------------
ALTER TABLE custom_roles
    ADD CONSTRAINT custom_roles_org_id_fkey
    FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- role_assignments
-- ---------------------------------------------------------------------------
ALTER TABLE role_assignments
    ADD CONSTRAINT role_assignments_org_id_fkey
    FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE role_assignments
    ADD CONSTRAINT role_assignments_role_id_fkey
    FOREIGN KEY (role_id) REFERENCES custom_roles(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- llm_provider_configs
-- ---------------------------------------------------------------------------
ALTER TABLE llm_provider_configs
    ADD CONSTRAINT llm_provider_configs_org_id_fkey
    FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- data_residency_configs
-- ---------------------------------------------------------------------------
ALTER TABLE data_residency_configs
    ADD CONSTRAINT data_residency_configs_org_id_fkey
    FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- compliance_reports
-- ---------------------------------------------------------------------------
ALTER TABLE compliance_reports
    ADD CONSTRAINT compliance_reports_org_id_fkey
    FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- delivery_workflows
-- ---------------------------------------------------------------------------
ALTER TABLE delivery_workflows
    ADD CONSTRAINT delivery_workflows_org_id_fkey
    FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE delivery_workflows
    ADD CONSTRAINT delivery_workflows_repo_id_fkey
    FOREIGN KEY (repo_id) REFERENCES repositories(id) ON DELETE SET NULL;

-- ---------------------------------------------------------------------------
-- workflow_step_executions
-- ---------------------------------------------------------------------------
ALTER TABLE workflow_step_executions
    ADD CONSTRAINT workflow_step_executions_workflow_id_fkey
    FOREIGN KEY (workflow_id) REFERENCES delivery_workflows(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- auto_merge_configs
-- ---------------------------------------------------------------------------
ALTER TABLE auto_merge_configs
    ADD CONSTRAINT auto_merge_configs_org_id_fkey
    FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE auto_merge_configs
    ADD CONSTRAINT auto_merge_configs_repo_id_fkey
    FOREIGN KEY (repo_id) REFERENCES repositories(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- auto_merge_logs
-- ---------------------------------------------------------------------------
ALTER TABLE auto_merge_logs
    ADD CONSTRAINT auto_merge_logs_org_id_fkey
    FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE auto_merge_logs
    ADD CONSTRAINT auto_merge_logs_pr_id_fkey
    FOREIGN KEY (pr_id) REFERENCES pull_requests(id) ON DELETE CASCADE;

-- ============================================================================
-- Done
-- ============================================================================
DO $$
BEGIN
    RAISE NOTICE 'Migration complete. All FK constraints rebuilt with ON DELETE rules.';
END $$;

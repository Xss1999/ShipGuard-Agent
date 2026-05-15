"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import type { OrgDto, RepoDto, MemberDto, RepositorySettingsDto, RiskPathDto, AutoMergeConfigDto } from "../dashboard-api";
import { fetchRepoSettings, updateRepoSettings } from "../dashboard-api";

const QUICK_LINKS = [
  { href: "/dashboard/rules", label: "Rules", description: "Manage security rules and policies" },
  { href: "/dashboard/memories", label: "Memory", description: "Team memory and knowledge base" },
  { href: "/dashboard/analytics", label: "Analytics", description: "Security metrics and trends" },
  { href: "/dashboard/members", label: "Members", description: "Organization members and roles" },
  { href: "/dashboard/audit-logs", label: "Audit Log", description: "Activity and change history" }
];

/** 模板规则显示名称 */
const RULE_LABELS: Record<string, string> = {
  migration_rollback_required: "数据库迁移需要回滚方案",
  auth_security_requires_tests: "认证安全变更需要测试",
  dependency_manifest_requires_lockfile: "依赖清单需要锁文件",
  ci_deploy_change_requires_successful_check: "CI/部署变更需要成功检查"
};

export function SettingsClient({
  org,
  repos,
  members,
  login,
  currentUserId
}: {
  org: OrgDto;
  repos: RepoDto[];
  members: MemberDto[];
  login: string;
  currentUserId: string;
}) {
  const currentUserMember = members.find((m) => m.user_id === currentUserId);

  // 仓库设置编辑器状态
  const [selectedRepoId, setSelectedRepoId] = useState<string | null>(
    repos.length > 0 ? repos[0].id : null
  );
  const [settings, setSettings] = useState<RepositorySettingsDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  // 加载选中仓库的设置
  useEffect(() => {
    if (!selectedRepoId) {
      setSettings(null);
      return;
    }
    setLoading(true);
    setSaveMessage(null);
    fetchRepoSettings(selectedRepoId)
      .then((s) => setSettings(s))
      .catch((err) => {
        console.error("Failed to load settings:", err);
        setSettings(null);
      })
      .finally(() => setLoading(false));
  }, [selectedRepoId]);

  // 保存设置
  const handleSave = useCallback(async () => {
    if (!selectedRepoId || !settings) return;
    setSaving(true);
    setSaveMessage(null);
    try {
      const updated = await updateRepoSettings(selectedRepoId, settings);
      setSettings(updated);
      setSaveMessage("已保存");
      setTimeout(() => setSaveMessage(null), 3000);
    } catch (err: any) {
      setSaveMessage(`保存失败: ${err.message ?? "Unknown error"}`);
    } finally {
      setSaving(false);
    }
  }, [selectedRepoId, settings]);

  // 更新设置字段的辅助函数
  const updateField = <K extends keyof RepositorySettingsDto>(
    key: K,
    value: RepositorySettingsDto[K]
  ) => {
    if (!settings) return;
    setSettings({ ...settings, [key]: value });
  };

  // 更新模板规则开关
  const toggleTemplateRule = (ruleId: string) => {
    if (!settings) return;
    setSettings({
      ...settings,
      enabled_template_rules: {
        ...settings.enabled_template_rules,
        [ruleId]: !settings.enabled_template_rules[ruleId]
      }
    });
  };

  // 添加风险路径
  const addRiskPath = () => {
    if (!settings) return;
    const newPath: RiskPathDto = {
      id: crypto.randomUUID(),
      name: "",
      patterns: [],
      severity: "medium",
      enabled: true
    };
    setSettings({ ...settings, risk_paths: [...settings.risk_paths, newPath] });
  };

  // 删除风险路径
  const removeRiskPath = (index: number) => {
    if (!settings) return;
    const paths = [...settings.risk_paths];
    paths.splice(index, 1);
    setSettings({ ...settings, risk_paths: paths });
  };

  // 更新风险路径
  const updateRiskPath = (index: number, field: keyof RiskPathDto, value: any) => {
    if (!settings) return;
    const paths = [...settings.risk_paths];
    paths[index] = { ...paths[index], [field]: value };
    setSettings({ ...settings, risk_paths: paths });
  };

  // ===== Auto-Merge 配置 =====
  const [autoMergeRepoId, setAutoMergeRepoId] = useState<string | null>(null);
  const [autoMergeConfig, setAutoMergeConfig] = useState<AutoMergeConfigDto | null>(null);
  const [autoMergeLoading, setAutoMergeLoading] = useState(false);
  const [autoMergeSaving, setAutoMergeSaving] = useState(false);
  const [autoMergeSaveMessage, setAutoMergeSaveMessage] = useState<string | null>(null);

  // 加载 Auto-Merge 配置
  useEffect(() => {
    if (!autoMergeRepoId) {
      setAutoMergeConfig(null);
      return;
    }
    setAutoMergeLoading(true);
    setAutoMergeSaveMessage(null);
    const params = new URLSearchParams();
    params.set("action", "fetchConfig");
    params.set("orgId", org.id);
    params.set("repoId", autoMergeRepoId);
    fetch(`/dashboard/auto-merge/api?${params.toString()}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`API ${res.status}`);
        const data = await res.json();
        return data.data ?? data;
      })
      .then((config: AutoMergeConfigDto) => setAutoMergeConfig(config))
      .catch((err) => {
        console.error("Failed to load auto-merge config:", err);
        setAutoMergeConfig(null);
      })
      .finally(() => setAutoMergeLoading(false));
  }, [autoMergeRepoId, org.id]);

  // 保存 Auto-Merge 配置
  const handleAutoMergeSave = useCallback(async () => {
    if (!autoMergeRepoId || !autoMergeConfig) return;
    setAutoMergeSaving(true);
    setAutoMergeSaveMessage(null);
    try {
      const params = new URLSearchParams();
      params.set("action", "saveConfig");
      params.set("orgId", org.id);
      params.set("repoId", autoMergeRepoId);
      const res = await fetch(`/dashboard/auto-merge/api?${params.toString()}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: autoMergeConfig.enabled,
          min_risk_level: autoMergeConfig.min_risk_level,
          wait_hours: autoMergeConfig.wait_hours,
          require_tests: autoMergeConfig.require_tests,
        }),
      });
      if (!res.ok) throw new Error(`API ${res.status}`);
      const data = await res.json();
      const updated = data.data ?? data;
      setAutoMergeConfig(updated);
      setAutoMergeSaveMessage("已保存");
      setTimeout(() => setAutoMergeSaveMessage(null), 3000);
    } catch (err: any) {
      setAutoMergeSaveMessage(`保存失败: ${err.message ?? "Unknown error"}`);
    } finally {
      setAutoMergeSaving(false);
    }
  }, [autoMergeRepoId, autoMergeConfig, org.id]);

  return (
    <div style={{ marginTop: 24 }}>
      {/* 原有内容：概览卡片 */}
      <div className="opsMetricGrid">
        <article>
          <span>User Info</span>
          <strong>{login}</strong>
          <small className="muted">ID: {currentUserId}</small>
          <small className="muted">
            Role: {currentUserMember?.role ?? org.role ?? "member"}
          </small>
        </article>
        <article>
          <span>Organization</span>
          <strong>{org.name}</strong>
          <small className="muted">Slug: {org.slug}</small>
          <small className="muted">Members: {members.length}</small>
        </article>
        <article>
          <span>Repositories</span>
          <strong>{repos.length}</strong>
          <small className="muted">
            Active: {repos.filter((r) => r.is_active).length}
          </small>
          <small className="muted">
            Inactive: {repos.filter((r) => !r.is_active).length}
          </small>
        </article>
      </div>

      {/* 原有内容：仓库概览表 */}
      <div className="opsPanel">
        <div className="opsPanelHeader">
          <h3>Repositories Overview</h3>
          <span>{repos.length} total</span>
        </div>
        <div className="opsTableWrap">
          <table className="opsTable">
            <thead>
              <tr>
                <th>Repository</th>
                <th>Default Branch</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {repos.map((repo) => (
                <tr key={repo.id}>
                  <td>
                    <strong>{repo.full_name}</strong>
                    <small className="muted">{repo.provider}</small>
                  </td>
                  <td>
                    <code>{repo.default_branch}</code>
                  </td>
                  <td>
                    <span className={`riskBadge ${repo.is_active ? "risk-low" : "risk-medium"}`}>
                      {repo.is_active ? "Active" : "Inactive"}
                    </span>
                  </td>
                </tr>
              ))}
              {repos.length === 0 && (
                <tr>
                  <td colSpan={3} style={{ textAlign: "center" }}>
                    <span className="muted">No repositories found.</span>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ===== 新增：仓库设置编辑器 ===== */}
      <div className="opsPanel">
        <div className="opsPanelHeader">
          <h3>Repository Settings</h3>
        </div>

        {repos.length === 0 ? (
          <p className="muted" style={{ padding: 16 }}>
            没有可用的仓库。请先安装 GitHub App。
          </p>
        ) : (
          <div style={{ padding: 16 }}>
            {/* 仓库选择器 */}
            <div style={{ marginBottom: 20 }}>
              <label style={{ display: "block", fontSize: 14, fontWeight: 600, marginBottom: 6 }}>
                选择仓库
              </label>
              <select
                value={selectedRepoId ?? ""}
                onChange={(e) => setSelectedRepoId(e.target.value)}
                style={{
                  fontSize: 14,
                  padding: "8px 12px",
                  borderRadius: 8,
                  border: "1px solid var(--border)",
                  width: "100%",
                  maxWidth: 400
                }}
              >
                {repos.map((repo) => (
                  <option key={repo.id} value={repo.id}>
                    {repo.full_name}
                  </option>
                ))}
              </select>
            </div>

            {/* 加载状态 */}
            {loading && (
              <p className="muted" style={{ fontSize: 14 }}>加载设置中...</p>
            )}

            {/* 设置表单 */}
            {settings && !loading && (
              <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
                {/* 通用设置 */}
                <div style={{ background: "var(--card)", borderRadius: 12, padding: 16, border: "1px solid var(--border)" }}>
                  <h4 style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>通用设置</h4>
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    <ToggleRow
                      label="自动分析 PR"
                      description="自动对新 PR 进行安全分析"
                      checked={settings.auto_analyze_pr}
                      onChange={(v) => updateField("auto_analyze_pr", v)}
                    />
                    <ToggleRow
                      label="高风险时失败 Check"
                      description="高风险 PR 将 GitHub Check 标记为失败"
                      checked={settings.fail_check_on_high_risk}
                      onChange={(v) => updateField("fail_check_on_high_risk", v)}
                    />
                  </div>
                </div>

                {/* 模板规则 */}
                <div style={{ background: "var(--card)", borderRadius: 12, padding: 16, border: "1px solid var(--border)" }}>
                  <h4 style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>模板规则</h4>
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    {Object.entries(RULE_LABELS).map(([ruleId, label]) => (
                      <ToggleRow
                        key={ruleId}
                        label={label}
                        checked={settings.enabled_template_rules[ruleId] ?? false}
                        onChange={() => toggleTemplateRule(ruleId)}
                      />
                    ))}
                  </div>
                </div>

                {/* 风险路径 */}
                <div style={{ background: "var(--card)", borderRadius: 12, padding: 16, border: "1px solid var(--border)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                    <h4 style={{ fontSize: 15, fontWeight: 600 }}>风险路径</h4>
                    <button
                      onClick={addRiskPath}
                      style={{
                        fontSize: 13,
                        padding: "4px 12px",
                        borderRadius: 6,
                        border: "1px solid var(--border)",
                        background: "var(--bg)",
                        cursor: "pointer"
                      }}
                    >
                      + 添加风险路径
                    </button>
                  </div>

                  {settings.risk_paths.length === 0 ? (
                    <p className="muted" style={{ fontSize: 13 }}>暂无风险路径配置</p>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                      {settings.risk_paths.map((rp, idx) => (
                        <div key={rp.id} style={{ padding: 12, border: "1px solid var(--border)", borderRadius: 8, background: "var(--bg)" }}>
                          <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>
                            <input
                              type="text"
                              placeholder="路径名称"
                              value={rp.name}
                              onChange={(e) => updateRiskPath(idx, "name", e.target.value)}
                              required
                              minLength={1}
                              maxLength={128}
                              style={{ flex: 1, fontSize: 13, padding: "4px 8px", borderRadius: 6, border: "1px solid var(--border)" }}
                            />
                            <select
                              value={rp.severity}
                              onChange={(e) => updateRiskPath(idx, "severity", e.target.value)}
                              style={{ fontSize: 13, padding: "4px 8px", borderRadius: 6, border: "1px solid var(--border)" }}
                            >
                              <option value="low">Low</option>
                              <option value="medium">Medium</option>
                              <option value="high">High</option>
                              <option value="critical">Critical</option>
                            </select>
                            <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 13 }}>
                              <input
                                type="checkbox"
                                checked={rp.enabled}
                                onChange={(e) => updateRiskPath(idx, "enabled", e.target.checked)}
                              />
                              启用
                            </label>
                            <button
                              onClick={() => removeRiskPath(idx)}
                              style={{ fontSize: 12, color: "#dc2626", background: "none", border: "none", cursor: "pointer" }}
                            >
                              删除
                            </button>
                          </div>
                          <textarea
                            placeholder="匹配模式（每行一个），如 services/billing/**"
                            value={rp.patterns.join("\n")}
                            onChange={(e) =>
                              updateRiskPath(idx, "patterns", e.target.value.split("\n").filter((p) => p.trim()))
                            }
                            rows={2}
                            maxLength={2048}
                            style={{
                              width: "100%",
                              fontSize: 12,
                              padding: "4px 8px",
                              borderRadius: 6,
                              border: "1px solid var(--border)",
                              resize: "vertical",
                              fontFamily: "monospace"
                            }}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 保存按钮 */}
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <button
                    className="primaryAction"
                    onClick={handleSave}
                    disabled={saving}
                    style={{ fontSize: 14, padding: "8px 24px" }}
                  >
                    {saving ? "保存中..." : "保存设置"}
                  </button>
                  {saveMessage && (
                    <span style={{ fontSize: 13, color: saveMessage.startsWith("保存失败") ? "#dc2626" : "#16a34a" }}>
                      {saveMessage}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 原有内容：快速链接 */}
      <div className="opsPanel">
        <div className="opsPanelHeader">
          <h3>Quick Links</h3>
        </div>
        <div className="opsMetricGrid" style={{ marginTop: 8 }}>
          {QUICK_LINKS.map((link) => (
            <article key={link.href} style={{ textDecoration: "none" }}>
              <Link href={link.href} style={{ textDecoration: "none", color: "inherit" }}>
                <strong style={{ fontSize: 16 }}>{link.label}</strong>
                <small className="muted">{link.description}</small>
              </Link>
            </article>
          ))}
        </div>
      </div>

      {/* ===== Auto-Merge 配置 ===== */}
      <div className="opsPanel">
        <div className="opsPanelHeader">
          <h3>Auto-Merge 配置</h3>
        </div>

        {repos.length === 0 ? (
          <p className="muted" style={{ padding: 16 }}>
            没有可用的仓库。请先安装 GitHub App。
          </p>
        ) : (
          <div style={{ padding: 16 }}>
            {/* 仓库选择器 */}
            <div style={{ marginBottom: 20 }}>
              <label style={{ display: "block", fontSize: 14, fontWeight: 600, marginBottom: 6 }}>
                选择仓库
              </label>
              <select
                value={autoMergeRepoId ?? ""}
                onChange={(e) => setAutoMergeRepoId(e.target.value || null)}
                style={{
                  fontSize: 14,
                  padding: "8px 12px",
                  borderRadius: 8,
                  border: "1px solid var(--border)",
                  width: "100%",
                  maxWidth: 400
                }}
              >
                <option value="">— 选择仓库 —</option>
                {repos.map((repo) => (
                  <option key={repo.id} value={repo.id}>
                    {repo.full_name}
                  </option>
                ))}
              </select>
            </div>

            {/* 加载状态 */}
            {autoMergeLoading && (
              <p className="muted" style={{ fontSize: 14 }}>加载 Auto-Merge 配置中...</p>
            )}

            {/* 配置表单 */}
            {autoMergeConfig && !autoMergeLoading && (
              <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
                <div style={{ background: "var(--card)", borderRadius: 12, padding: 16, border: "1px solid var(--border)" }}>
                  <h4 style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>自动合入设置</h4>
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    <ToggleRow
                      label="启用自动合入"
                      description="开启后符合条件的 PR 将自动合并"
                      checked={autoMergeConfig.enabled}
                      onChange={(v) => setAutoMergeConfig({ ...autoMergeConfig, enabled: v })}
                    />

                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <div>
                        <span style={{ fontSize: 14, fontWeight: 500 }}>最低风险等级</span>
                        <small className="muted" style={{ display: "block", fontSize: 12 }}>
                          低于此等级的 PR 将被自动合入
                        </small>
                      </div>
                      <select
                        value={autoMergeConfig.min_risk_level}
                        onChange={(e) => setAutoMergeConfig({ ...autoMergeConfig, min_risk_level: e.target.value })}
                        style={{
                          fontSize: 13,
                          padding: "4px 8px",
                          borderRadius: 6,
                          border: "1px solid var(--border)",
                          width: 140
                        }}
                      >
                        <option value="low">Low</option>
                        <option value="medium">Medium</option>
                        <option value="high">High</option>
                        <option value="critical">Critical</option>
                      </select>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <div>
                        <span style={{ fontSize: 14, fontWeight: 500 }}>等待时间（小时）</span>
                        <small className="muted" style={{ display: "block", fontSize: 12 }}>
                          PR 创建后等待多久再自动合入
                        </small>
                      </div>
                      <input
                        type="number"
                        min={0}
                        max={168}
                        value={autoMergeConfig.wait_hours}
                        onChange={(e) =>
                          setAutoMergeConfig({ ...autoMergeConfig, wait_hours: parseInt(e.target.value) || 0 })
                        }
                        style={{
                          width: 80,
                          fontSize: 13,
                          padding: "4px 8px",
                          borderRadius: 6,
                          border: "1px solid var(--border)",
                          textAlign: "center"
                        }}
                      />
                    </div>

                    <ToggleRow
                      label="要求测试通过"
                      description="仅允许包含测试变更的 PR 自动合入"
                      checked={autoMergeConfig.require_tests}
                      onChange={(v) => setAutoMergeConfig({ ...autoMergeConfig, require_tests: v })}
                    />
                  </div>
                </div>

                {/* 保存按钮 */}
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <button
                    className="primaryAction"
                    onClick={handleAutoMergeSave}
                    disabled={autoMergeSaving}
                    style={{ fontSize: 14, padding: "8px 24px" }}
                  >
                    {autoMergeSaving ? "保存中..." : "保存 Auto-Merge 配置"}
                  </button>
                  {autoMergeSaveMessage && (
                    <span style={{ fontSize: 13, color: autoMergeSaveMessage.startsWith("保存失败") ? "#dc2626" : "#16a34a" }}>
                      {autoMergeSaveMessage}
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* 未选择仓库或未配置 */}
            {autoMergeRepoId && !autoMergeConfig && !autoMergeLoading && (
              <p className="muted" style={{ fontSize: 13 }}>
                该仓库尚未配置 Auto-Merge。
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** 开关行组件 */
function ToggleRow({
  label,
  description,
  checked,
  onChange
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "4px 0" }}>
      <div>
        <span style={{ fontSize: 14, fontWeight: 500 }}>{label}</span>
        {description && (
          <small className="muted" style={{ display: "block", fontSize: 12 }}>{description}</small>
        )}
      </div>
      <button
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        onKeyDown={(e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); onChange(!checked); } }}
        style={{
          width: 44,
          height: 24,
          borderRadius: 12,
          border: "none",
          background: checked ? "#16a34a" : "#d1d5db",
          position: "relative",
          cursor: "pointer",
          transition: "background 0.2s",
          flexShrink: 0
        }}
      >
        <span
          style={{
            position: "absolute",
            top: 2,
            left: checked ? 22 : 2,
            width: 20,
            height: 20,
            borderRadius: "50%",
            background: "white",
            transition: "left 0.2s",
            boxShadow: "0 1px 3px rgba(0,0,0,0.2)"
          }}
        />
      </button>
    </div>
  );
}

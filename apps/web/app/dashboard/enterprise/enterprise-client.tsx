"use client";

import { useState, useEffect, useCallback } from "react";
import type { OrgDto, RepoDto, MemberDto } from "../dashboard-api";
import {
  fetchSSOConfig,
  updateSSOConfig,
  fetchCustomRoles,
  createCustomRole,
  updateCustomRole,
  deleteCustomRole,
  fetchPermissions,
  fetchLLMConfig,
  saveLLMConfig,
  fetchLLMProviders,
  testLLMConnection,
  fetchComplianceScore,
  generateComplianceReport,
  fetchComplianceReport,
  type SSOConfigDto,
  type CustomRoleDto,
  type PermissionListDto,
  type LLMConfigDto,
  type LLMConfigItemDto,
  type LLMProviderInfoDto,
  type LLMConnectionTestDto,
  type ComplianceScoreDto,
  type ComplianceReportDto
} from "../dashboard-api";

type TabId = "sso" | "rbac" | "llm" | "compliance";

const TABS: { id: TabId; label: string }[] = [
  { id: "sso", label: "SSO 单点登录" },
  { id: "rbac", label: "RBAC 角色权限" },
  { id: "llm", label: "LLM 模型配置" },
  { id: "compliance", label: "合规管理" }
];

const COMPLIANCE_TYPES = [
  { key: "soc2", label: "SOC 2" },
  { key: "iso27001", label: "ISO 27001" },
  { key: "gdpr", label: "GDPR" },
  { key: "hipaa", label: "HIPAA" }
];

/* ==========================================================================
   SSO 配置表单（本地编辑状态）
   ========================================================================== */
interface SsoFormState {
  provider: string;
  entry_point: string;
  issuer: string;
  cert: string;
  callback_url: string;
  enabled: boolean;
}

function ssoDtoToForm(dto: SSOConfigDto): SsoFormState {
  return {
    provider: dto.provider,
    entry_point: dto.entry_point,
    issuer: dto.issuer,
    cert: dto.cert,
    callback_url: dto.callback_url,
    enabled: dto.enabled
  };
}

/* ==========================================================================
   Main
   ========================================================================== */

export function EnterpriseClient({
  org,
  repos: _repos,
  members: _members,
  login: _login,
  githubId: _githubId
}: {
  org: OrgDto;
  repos: RepoDto[];
  members: MemberDto[];
  login: string;
  githubId: number;
}) {
  const [activeTab, setActiveTab] = useState<TabId>("sso");

  return (
    <div style={{ marginTop: 24 }}>
      <nav className="navTabs">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            className={`navTabBtn${activeTab === tab.id ? " active" : ""}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {activeTab === "sso" && <SsoTab orgId={org.id} />}
      {activeTab === "rbac" && <RbacTab orgId={org.id} />}
      {activeTab === "llm" && <LlmTab orgId={org.id} />}
      {activeTab === "compliance" && <ComplianceTab orgId={org.id} />}
    </div>
  );
}

/* ==========================================================================
   SSO Tab
   ========================================================================== */

function SsoTab({ orgId }: { orgId: string }) {
  const [config, setConfig] = useState<SSOConfigDto | null>(null);
  const [form, setForm] = useState<SsoFormState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    fetchSSOConfig(orgId)
      .then((cfg) => {
        setConfig(cfg);
        setForm(ssoDtoToForm(cfg));
      })
      .catch(() => { setConfig(null); setForm(null); })
      .finally(() => setLoading(false));
  }, [orgId]);

  const handleSave = useCallback(async () => {
    if (!form) return;
    setSaving(true);
    setMessage(null);
    try {
      const updated = await updateSSOConfig(orgId, {
        provider: form.provider,
        entry_point: form.entry_point,
        issuer: form.issuer,
        cert: form.cert,
        callback_url: form.callback_url,
        enabled: form.enabled
      });
      setConfig(updated);
      setForm(ssoDtoToForm(updated));
      setMessage("SSO 配置已保存");
      setTimeout(() => setMessage(null), 3000);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "未知错误";
      setMessage(`保存失败: ${msg}`);
    } finally {
      setSaving(false);
    }
  }, [orgId, form]);

  if (loading) return <p className="muted" style={{ padding: 16 }}>加载 SSO 配置中...</p>;

  return (
    <div className="opsPanel">
      <div className="opsPanelHeader">
        <h3>SSO 单点登录配置</h3>
        <span>{form?.provider ?? config?.provider ?? "未配置"}</span>
      </div>
      <div style={{ padding: 16 }}>
        {form && (
          <>
            <ToggleRow
              label="启用 SSO"
              checked={form.enabled}
              onChange={(v) => setForm({ ...form, enabled: v })}
            />

            <FormSelect
              label="认证协议"
              value={form.provider}
              onChange={(v) => setForm({ ...form, provider: v })}
              options={[
                { value: "saml", label: "SAML 2.0" },
                { value: "oidc", label: "OpenID Connect" }
              ]}
            />

            <FormField
              label="Entry Point (IdP SSO URL)"
              value={form.entry_point}
              onChange={(v) => setForm({ ...form, entry_point: v })}
              placeholder="https://idp.example.com/sso"
              type="url"
              required
            />

            <FormField
              label="Issuer (Entity ID)"
              value={form.issuer}
              onChange={(v) => setForm({ ...form, issuer: v })}
              placeholder="https://your-org.com/saml/metadata"
            />

            <FormField
              label="证书 (X.509 PEM)"
              value={form.cert}
              onChange={(v) => setForm({ ...form, cert: v })}
              placeholder="-----BEGIN CERTIFICATE-----"
              textarea
            />

            <FormField
              label="Callback URL"
              value={form.callback_url}
              onChange={(v) => setForm({ ...form, callback_url: v })}
              placeholder="https://your-app.com/auth/sso/callback"
              type="url"
              required
            />

            <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 16 }}>
              <button className="primaryAction" onClick={handleSave} disabled={saving}>
                {saving ? "保存中..." : "保存配置"}
              </button>
              {message && (
                <span style={{ fontSize: 13, color: message.startsWith("保存失败") ? "var(--danger)" : "#16a34a" }}>
                  {message}
                </span>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/* ==========================================================================
   RBAC Tab
   ========================================================================== */

const DEFAULT_ROLE_FORM = { name: "", description: "", permissions: [] as string[] };

function RbacTab({ orgId }: { orgId: string }) {
  const [roles, setRoles] = useState<CustomRoleDto[]>([]);
  const [permList, setPermList] = useState<PermissionListDto | null>(null);
  const [loading, setLoading] = useState(true);

  const [editingRole, setEditingRole] = useState<CustomRoleDto | null>(null);
  const [form, setForm] = useState(DEFAULT_ROLE_FORM);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const loadData = useCallback(() => {
    setLoading(true);
    Promise.all([
      fetchCustomRoles(orgId),
      fetchPermissions(orgId)
    ])
      .then(([r, p]) => { setRoles(r); setPermList(p); })
      .catch(() => { /* 静默失败 */ })
      .finally(() => setLoading(false));
  }, [orgId]);

  useEffect(() => { loadData(); }, [loadData]);

  const startCreate = () => {
    setEditingRole(null);
    setForm(DEFAULT_ROLE_FORM);
  };

  const startEdit = (role: CustomRoleDto) => {
    setEditingRole(role);
    setForm({ name: role.name, description: role.description, permissions: [...role.permissions] });
  };

  const cancelEdit = () => {
    setEditingRole(null);
    setForm(DEFAULT_ROLE_FORM);
  };

  const togglePermission = (permKey: string) => {
    setForm((prev) => ({
      ...prev,
      permissions: prev.permissions.includes(permKey)
        ? prev.permissions.filter((k) => k !== permKey)
        : [...prev.permissions, permKey]
    }));
  };

  const handleSave = useCallback(async () => {
    if (!form.name.trim()) {
      setMessage("角色名称不能为空");
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      if (editingRole) {
        await updateCustomRole(editingRole.id, form);
        setMessage("角色已更新");
      } else {
        await createCustomRole(orgId, form);
        setMessage("角色已创建");
      }
      cancelEdit();
      loadData();
      setTimeout(() => setMessage(null), 3000);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "未知错误";
      setMessage(`操作失败: ${msg}`);
    } finally {
      setSaving(false);
    }
  }, [orgId, form, editingRole, loadData]);

  const handleDelete = async (role: CustomRoleDto) => {
    if (!confirm(`确认删除角色「${role.name}」？此操作不可撤销。`)) return;
    try {
      await deleteCustomRole(role.id);
      setMessage(`角色「${role.name}」已删除`);
      loadData();
      setTimeout(() => setMessage(null), 3000);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "未知错误";
      setMessage(`删除失败: ${msg}`);
    }
  };

  /* 构建权限分组: PermissionListDto.groups 是 Record<string, string[]> */
  const permissionGroups: Array<{ category: string; keys: string[] }> = [];
  if (permList) {
    if (permList.groups && Object.keys(permList.groups).length > 0) {
      for (const [cat, keys] of Object.entries(permList.groups)) {
        permissionGroups.push({ category: cat, keys });
      }
    } else if (permList.permissions.length > 0) {
      permissionGroups.push({ category: "全部权限", keys: permList.permissions });
    }
  }

  /* 权限 key 到中文名映射 */
  const PERM_LABELS: Record<string, string> = {
    "sso:manage": "管理 SSO 配置",
    "sso:read": "查看 SSO 配置",
    "rbac:manage": "管理角色权限",
    "rbac:read": "查看角色权限",
    "llm:manage": "管理 LLM 配置",
    "llm:read": "查看 LLM 配置",
    "compliance:read": "查看合规报告",
    "compliance:manage": "管理合规报告",
    "org:admin": "组织管理员",
    "repo:admin": "仓库管理员",
    "repo:write": "仓库写入",
    "repo:read": "仓库读取"
  };

  if (loading) return <p className="muted" style={{ padding: 16 }}>加载角色权限数据中...</p>;

  return (
    <div>
      <div className="opsPanel">
        <div className="opsPanelHeader">
          <h3>自定义角色</h3>
          <button className="primaryAction" style={{ fontSize: 13 }} onClick={startCreate}>
            + 创建角色
          </button>
        </div>

        {roles.length === 0 ? (
          <p className="muted" style={{ padding: 16 }}>暂无自定义角色。</p>
        ) : (
          <div className="opsTableWrap">
            <table className="opsTable">
              <thead>
                <tr>
                  <th>角色名称</th>
                  <th>描述</th>
                  <th>权限数</th>
                  <th>默认</th>
                  <th>更新时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {roles.map((role) => (
                  <tr key={role.id}>
                    <td><strong>{role.name}</strong></td>
                    <td><small className="muted">{role.description || "—"}</small></td>
                    <td><code>{role.permissions.length}</code></td>
                    <td>{role.is_default ? <span className="riskBadge risk-low">默认</span> : <span className="muted">—</span>}</td>
                    <td><small className="muted">{new Date(role.updated_at).toLocaleDateString("zh-CN")}</small></td>
                    <td>
                      <div style={{ display: "flex", gap: 8 }}>
                        <button className="secondaryAction smallAction" onClick={() => startEdit(role)}>
                          编辑
                        </button>
                        {!role.is_default && (
                          <button className="deleteAction" onClick={() => handleDelete(role)}>
                            删除
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 编辑/创建表单 */}
      {(editingRole || form.name || form.description || form.permissions.length > 0) && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div className="opsPanelHeader">
            <h3>{editingRole ? `编辑角色: ${editingRole.name}` : "创建角色"}</h3>
            <button className="secondaryAction smallAction" onClick={cancelEdit}>取消</button>
          </div>
          <div style={{ padding: 16 }}>
            <FormField
              label="角色名称"
              value={form.name}
              onChange={(v) => setForm({ ...form, name: v })}
              placeholder="如: Security Admin"
            />
            <FormField
              label="描述"
              value={form.description}
              onChange={(v) => setForm({ ...form, description: v })}
              placeholder="角色用途说明"
            />

            <div style={{ marginTop: 12 }}>
              <label style={labelStyle}>权限分配</label>
              {permissionGroups.map((group) => (
                <div key={group.category} style={{ marginBottom: 12 }}>
                  <span className="categoryBadge" style={{ marginBottom: 6, display: "inline-block" }}>
                    {group.category}
                  </span>
                  <div className="permissionGrid">
                    {group.keys.map((key) => (
                      <label key={key} className="permissionItem">
                        <input
                          type="checkbox"
                          checked={form.permissions.includes(key)}
                          onChange={() => togglePermission(key)}
                        />
                        <div>
                          <strong>{PERM_LABELS[key] ?? key}</strong>
                          <small className="muted">{key}</small>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
              {permissionGroups.length === 0 && (
                <p className="muted">暂无可分配权限。</p>
              )}
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 16 }}>
              <button className="primaryAction" onClick={handleSave} disabled={saving}>
                {saving ? "保存中..." : editingRole ? "更新角色" : "创建角色"}
              </button>
              {message && (
                <span style={{ fontSize: 13, color: message.startsWith("操作失败") || message.startsWith("删除失败") ? "var(--danger)" : "#16a34a" }}>
                  {message}
                </span>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ==========================================================================
   LLM Tab
   ========================================================================== */

/** LLM 本地编辑表单（展平 LLMConfigDto + LLMConfigItemDto） */
interface LlmFormState {
  provider_name: string;
  api_key: string;
  base_url: string;
  model_name: string;
  enabled: boolean;
}

function llmConfigToForm(config: LLMConfigDto, item?: LLMConfigItemDto | null): LlmFormState {
  const c = item ?? config.config;
  return {
    provider_name: c?.provider_name ?? "",
    api_key: c?.api_key ?? "",
    base_url: c?.base_url ?? "",
    model_name: c?.model_name ?? "",
    enabled: c?.enabled ?? false
  };
}

function LlmTab({ orgId }: { orgId: string }) {
  const [config, setConfig] = useState<LLMConfigDto | null>(null);
  const [form, setForm] = useState<LlmFormState | null>(null);
  const [providers, setProviders] = useState<LLMProviderInfoDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<LLMConnectionTestDto | null>(null);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      fetchLLMConfig(orgId),
      fetchLLMProviders()
    ])
      .then(([cfg, prov]) => {
        setConfig(cfg);
        setForm(llmConfigToForm(cfg));
        setProviders(prov);
      })
      .catch(() => { /* 静默失败 */ })
      .finally(() => setLoading(false));
  }, [orgId]);

  const handleProviderChange = (providerName: string) => {
    if (!form) return;
    const provider = providers.find((p) => p.provider_name === providerName);
    const defaultModel = provider?.default_models?.[0] ?? "";
    const defaultBaseUrl = provider?.default_base_url ?? form.base_url;
    setForm({ ...form, provider_name: providerName, model_name: defaultModel, base_url: defaultBaseUrl });
  };

  const handleSave = useCallback(async () => {
    if (!form) return;
    setSaving(true);
    setMessage(null);
    try {
      const body = {
        provider_name: form.provider_name,
        api_key: form.api_key,
        base_url: form.base_url,
        model_name: form.model_name,
        enabled: form.enabled
      };
      await saveLLMConfig(orgId, body);
      const updated = await fetchLLMConfig(orgId);
      setConfig(updated);
      setForm(llmConfigToForm(updated));
      setMessage("LLM 配置已保存");
      setTimeout(() => setMessage(null), 3000);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "未知错误";
      setMessage(`保存失败: ${msg}`);
    } finally {
      setSaving(false);
    }
  }, [orgId, form]);

  const handleTestConnection = useCallback(async () => {
    if (!form) return;
    setTesting(true);
    setTestResult(null);
    try {
      const result = await testLLMConnection({
        provider_name: form.provider_name,
        api_key: form.api_key,
        base_url: form.base_url,
        model_name: form.model_name
      });
      setTestResult(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "未知错误";
      setTestResult({ success: false, latency_ms: 0, model_name: form.model_name, error: msg });
    } finally {
      setTesting(false);
    }
  }, [form]);

  if (loading) return <p className="muted" style={{ padding: 16 }}>加载 LLM 配置中...</p>;

  const selectedProvider = providers.find((p) => p.provider_name === form?.provider_name);
  const availableModels = selectedProvider?.default_models ?? [];

  return (
    <div className="opsPanel">
      <div className="opsPanelHeader">
        <h3>LLM 模型配置</h3>
        {form && <span>{form.enabled ? "已启用" : "已禁用"}</span>}
      </div>
      <div style={{ padding: 16 }}>
        {form && (
          <>
            <ToggleRow
              label="启用 LLM 分析"
              description="启用后 ShipGuard 将使用 LLM 进行 PR 安全分析"
              checked={form.enabled}
              onChange={(v) => setForm({ ...form, enabled: v })}
            />

            <FormSelect
              label="LLM 提供商"
              value={form.provider_name}
              onChange={handleProviderChange}
              options={providers.map((p) => ({ value: p.provider_name, label: p.display_name }))}
            />

            <FormField
              label="API Key"
              value={form.api_key}
              onChange={(v) => setForm({ ...form, api_key: v })}
              placeholder="sk-..."
              minLength={8}
              required
            />

            <FormField
              label="Base URL"
              value={form.base_url}
              onChange={(v) => setForm({ ...form, base_url: v })}
              placeholder="https://api.openai.com/v1"
            />

            <FormSelect
              label="模型"
              value={form.model_name}
              onChange={(v) => setForm({ ...form, model_name: v })}
              options={availableModels.map((m) => ({ value: m, label: m }))}
            />

            <div style={{ marginTop: 16, padding: 14, border: "1px solid var(--line)", borderRadius: 8 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                <div>
                  <strong style={{ fontSize: 14 }}>连接测试</strong>
                  <small className="muted" style={{ display: "block", fontSize: 12 }}>验证 LLM 提供商连接是否正常</small>
                </div>
                <button className="secondaryAction" onClick={handleTestConnection} disabled={testing}>
                  {testing ? "测试中..." : "测试连接"}
                </button>
              </div>
              {testResult && (
                <div className={`testResult ${testResult.success ? "success" : "fail"}`} style={{ marginTop: 10 }}>
                  <span className={`statusDot ${testResult.success ? "ready" : "pending"}`} />
                  <span style={{ fontSize: 13 }}>
                    {testResult.success
                      ? `连接成功 — 模型: ${testResult.model_name}, 延迟: ${testResult.latency_ms}ms`
                      : `连接失败 — ${testResult.error ?? "未知错误"}`}
                  </span>
                </div>
              )}
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 16 }}>
              <button className="primaryAction" onClick={handleSave} disabled={saving}>
                {saving ? "保存中..." : "保存配置"}
              </button>
              {message && (
                <span style={{ fontSize: 13, color: message.startsWith("保存失败") ? "var(--danger)" : "#16a34a" }}>
                  {message}
                </span>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/* ==========================================================================
   Compliance Tab
   ========================================================================== */

function ComplianceTab({ orgId }: { orgId: string }) {
  const [score, setScore] = useState<ComplianceScoreDto | null>(null);
  const [reportType, setReportType] = useState("soc2");
  const [report, setReport] = useState<ComplianceReportDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const loadScore = useCallback(() => {
    fetchComplianceScore(orgId)
      .then(setScore)
      .catch(() => setScore(null));
  }, [orgId]);

  const loadReport = useCallback(() => {
    fetchComplianceReport(orgId, reportType)
      .then(setReport)
      .catch(() => setReport(null));
  }, [orgId, reportType]);

  useEffect(() => {
    setLoading(true);
    Promise.all([loadScore(), loadReport()])
      .finally(() => setLoading(false));
  }, [loadScore, loadReport]);

  const handleGenerate = useCallback(async () => {
    setGenerating(true);
    setMessage(null);
    try {
      await generateComplianceReport(orgId, { report_type: reportType });
      setMessage("合规报告生成任务已提交");
      loadReport();
      setTimeout(() => setMessage(null), 3000);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "未知错误";
      setMessage(`生成失败: ${msg}`);
    } finally {
      setGenerating(false);
    }
  }, [orgId, reportType, loadReport]);

  if (loading) return <p className="muted" style={{ padding: 16 }}>加载合规数据中...</p>;

  const scorePercent = score?.overall ?? 0;
  const gaugeColor =
    scorePercent >= 80 ? "var(--accent)" :
    scorePercent >= 50 ? "var(--warning)" :
    "var(--danger)";

  const categoryEntries = score?.by_category
    ? Object.entries(score.by_category)
    : [];

  return (
    <div>
      <div className="opsPanel">
        <div className="opsPanelHeader">
          <h3>合规评分</h3>
          {score && <span>{score.passed_controls}/{score.total_controls} 控件通过</span>}
        </div>
        <div style={{ padding: 16, textAlign: "center" }}>
          <div className="gaugeWrap">
            <svg className="gauge" viewBox="0 0 120 120" width="160" height="160">
              <circle cx="60" cy="60" r="52" fill="none" stroke="var(--line)" strokeWidth="10" />
              <circle
                cx="60" cy="60" r="52"
                fill="none"
                stroke={gaugeColor}
                strokeWidth="10"
                strokeLinecap="round"
                strokeDasharray={`${(scorePercent / 100) * 327} 327`}
                transform="rotate(-90 60 60)"
                style={{ transition: "stroke-dasharray 0.6s ease" }}
              />
              <text x="60" y="55" textAnchor="middle" fontSize="28" fontWeight="700" fill="var(--ink)">
                {scorePercent}%
              </text>
              <text x="60" y="75" textAnchor="middle" fontSize="12" fill="var(--muted)">
                综合评分
              </text>
            </svg>
          </div>

          {score && (
            <div className="opsMetricGrid" style={{ marginTop: 16 }}>
              <article>
                <span>已通过</span>
                <strong>{score.passed_controls}</strong>
              </article>
              <article>
                <span>失败</span>
                <strong style={{ color: "var(--danger)" }}>{score.failed_controls}</strong>
              </article>
              <article>
                <span>警告</span>
                <strong style={{ color: "var(--warning)" }}>{score.warning_controls}</strong>
              </article>
            </div>
          )}

          {categoryEntries.length > 0 && (
            <div className="opsMetricGrid" style={{ marginTop: 16 }}>
              {categoryEntries.map(([cat, val]) => (
                <article key={cat}>
                  <span>{cat.toUpperCase()}</span>
                  <strong>{val}%</strong>
                  <div className="confidenceBar" style={{ width: "100%" }}>
                    <div
                      className="confidenceBarFill"
                      style={{
                        width: `${val}%`,
                        background: Number(val) >= 80 ? "var(--accent)" : Number(val) >= 50 ? "var(--warning)" : "var(--danger)"
                      }}
                    />
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="opsPanel" style={{ marginTop: 16 }}>
        <div className="opsPanelHeader">
          <h3>生成合规报告</h3>
        </div>
        <div style={{ padding: 16 }}>
          <FormSelect
            label="合规标准"
            value={reportType}
            onChange={setReportType}
            options={COMPLIANCE_TYPES.map((t) => ({ value: t.key, label: t.label }))}
          />

          <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 12 }}>
            <button className="primaryAction" onClick={handleGenerate} disabled={generating}>
              {generating ? "生成中..." : "生成报告"}
            </button>
            {message && (
              <span style={{ fontSize: 13, color: message.startsWith("生成失败") ? "var(--danger)" : "#16a34a" }}>
                {message}
              </span>
            )}
          </div>
        </div>
      </div>

      {report && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div className="opsPanelHeader">
            <h3>最新合规报告</h3>
            <span className={`riskBadge ${report.status === "completed" ? "risk-low" : "risk-medium"}`}>
              {report.status === "completed" ? "已完成" : report.status}
            </span>
          </div>
          <div style={{ padding: 16 }}>
            <div style={{ display: "grid", gap: 8 }}>
              <div>
                <dt>报告类型</dt>
                <dd>{report.report_type.toUpperCase()}</dd>
              </div>
              <div>
                <dt>生成时间</dt>
                <dd>{new Date(report.generated_at).toLocaleDateString("zh-CN")}</dd>
              </div>
              <div>
                <dt>有效期至</dt>
                <dd>{new Date(report.valid_until).toLocaleDateString("zh-CN")}</dd>
              </div>
              <div>
                <dt>控件总数</dt>
                <dd>{report.total_controls}</dd>
              </div>
              {report.findings.length > 0 && (
                <div>
                  <dt>发现项</dt>
                  <dd>
                    <ul className="compactList">
                      {report.findings.map((f, i) => (
                        <li key={i}><span>{f}</span></li>
                      ))}
                    </ul>
                  </dd>
                </div>
              )}
            </div>
            {report.score && (
              <div style={{ marginTop: 12 }}>
                <dt>报告评分</dt>
                <dd>
                  <span className="riskBadge risk-low">{report.score.overall}%</span>
                  {" "}通过 {report.score.passed_controls}/{report.score.total_controls}
                </dd>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ==========================================================================
   通用表单组件
   ========================================================================== */

const labelStyle: React.CSSProperties = {
  display: "block",
  fontSize: 14,
  fontWeight: 600,
  marginBottom: 6,
  color: "var(--ink)"
};

const inputStyle: React.CSSProperties = {
  fontSize: 14,
  padding: "8px 12px",
  borderRadius: 6,
  border: "1px solid var(--line)",
  background: "var(--panel)",
  color: "var(--ink)",
  width: "100%",
  maxWidth: 480,
  fontFamily: "inherit"
};

function FormField({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  textarea = false,
  required: isRequired = false,
  minLength: minLen,
  maxLength: maxLen
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: string;
  textarea?: boolean;
  required?: boolean;
  minLength?: number;
  maxLength?: number;
}) {
  return (
    <div style={{ marginBottom: 12 }}>
      <label style={labelStyle}>{label}{isRequired ? <span style={{ color: "var(--danger)" }}> *</span> : null}</label>
      {textarea ? (
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          rows={4}
          required={isRequired}
          minLength={minLen}
          maxLength={maxLen}
          style={{
            ...inputStyle,
            resize: "vertical",
            fontFamily: "monospace",
            fontSize: 12,
            maxWidth: 600
          }}
        />
      ) : (
        <input
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          required={isRequired}
          minLength={minLen}
          maxLength={maxLen}
          style={inputStyle}
        />
      )}
    </div>
  );
}

function FormSelect({
  label,
  value,
  onChange,
  options
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <div style={{ marginBottom: 12 }}>
      <label style={labelStyle}>{label}</label>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={inputStyle}
      >
        {options.length === 0 && <option value="">—</option>}
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>{opt.label}</option>
        ))}
      </select>
    </div>
  );
}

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
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "6px 0", marginBottom: 12, maxWidth: 480 }}>
      <div>
        <span style={{ fontSize: 14, fontWeight: 500 }}>{label}</span>
        {description && (
          <small className="muted" style={{ display: "block", fontSize: 12 }}>{description}</small>
        )}
      </div>
      <button
        onClick={() => onChange(!checked)}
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
        type="button"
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

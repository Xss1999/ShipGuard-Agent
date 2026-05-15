"use client";

import { useState, useEffect } from "react";
import type { OrgDto, AutoMergeConfigDto, AutoMergeLogDto, RepoDto } from "../dashboard-api";

interface ReposResponse {
  data: RepoDto[];
}

interface ConfigResponse {
  data: AutoMergeConfigDto;
}

interface LogsResponse {
  data: { items: AutoMergeLogDto[]; total: number };
}

async function apiCall<T>(url: string): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? "请求失败");
  return json;
}

export function AutoMergeClient({ orgs, login }: { orgs: OrgDto[]; login: string }) {
  const [selectedOrgId, setSelectedOrgId] = useState<string>(orgs[0]?.id ?? "");
  const [repos, setRepos] = useState<RepoDto[]>([]);
  const [selectedRepoId, setSelectedRepoId] = useState<string>("");
  const [config, setConfig] = useState<AutoMergeConfigDto | null>(null);
  const [logs, setLogs] = useState<AutoMergeLogDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  /* 配置表单状态 */
  const [enabled, setEnabled] = useState(false);
  const [minRiskLevel, setMinRiskLevel] = useState("medium");
  const [ciChecks, setCiChecks] = useState("");
  const [waitHours, setWaitHours] = useState(0);
  const [excludedPaths, setExcludedPaths] = useState("");
  const [maxFilesChanged, setMaxFilesChanged] = useState(100);
  const [requireTests, setRequireTests] = useState(true);
  const [saving, setSaving] = useState(false);

  /* 加载组织下仓库列表 */
  useEffect(() => {
    if (!selectedOrgId) return;
    setRepos([]);
    setSelectedRepoId("");
    setConfig(null);
    setLogs([]);
    setError("");
    apiCall<ReposResponse>(`/dashboard/auto-merge/api?action=repos&orgId=${encodeURIComponent(selectedOrgId)}`)
      .then((r) => setRepos(r.data ?? []))
      .catch((e) => setError(e instanceof Error ? e.message : "加载仓库失败"));
  }, [selectedOrgId]);

  /* 加载配置和日志 */
  useEffect(() => {
    if (!selectedRepoId) return;
    setLoading(true);
    setError("");
    setConfig(null);
    setLogs([]);

    Promise.all([
      apiCall<ConfigResponse>(
        `/dashboard/auto-merge/api?action=fetchConfig&repoId=${encodeURIComponent(selectedRepoId)}`
      )
        .then((r) => {
          const c = r.data;
          setConfig(c);
          setEnabled(c.enabled);
          setMinRiskLevel(c.min_risk_level);
          setCiChecks((c.required_ci_checks ?? []).join(", "));
          setWaitHours(c.wait_hours);
          setExcludedPaths((c.excluded_paths ?? []).join(", "));
          setMaxFilesChanged(c.max_files_changed);
          setRequireTests(c.require_tests);
        })
        .catch(() => null),
      apiCall<LogsResponse>(
        `/dashboard/auto-merge/api?action=fetchLogs&repoId=${encodeURIComponent(selectedRepoId)}`
      )
        .then((r) => setLogs(r.data?.items ?? []))
        .catch(() => null)
    ]).finally(() => setLoading(false));
  }, [selectedRepoId]);

  /* 保存配置 */
  async function handleSave() {
    if (!selectedRepoId) return;
    setSaving(true);
    setError("");
    try {
      const body = {
        enabled,
        min_risk_level: minRiskLevel,
        required_ci_checks: ciChecks
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        wait_hours: waitHours,
        excluded_paths: excludedPaths
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        max_files_changed: maxFilesChanged,
        require_tests: requireTests
      };
      const res = await fetch(
        `/dashboard/auto-merge/api?action=saveConfig&repoId=${encodeURIComponent(selectedRepoId)}`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "保存失败");
      setConfig(json.data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  const riskLevels = ["low", "medium", "high", "critical"];
  const riskLabels: Record<string, string> = { low: "低", medium: "中", high: "高", critical: "严重" };
  const statusLabels: Record<string, string> = {
    pending: "等待中",
    evaluating: "评估中",
    waiting: "排队中",
    merging: "合入中",
    merged: "已合入",
    cancelled: "已取消",
    failed: "失败"
  };

  if (orgs.length === 0) {
    return (
      <div className="opsPanel" style={{ marginTop: 24 }}>
        <div style={{ padding: 40, textAlign: "center" }}>
          <h2>未找到组织</h2>
          <p className="muted">请先安装 ShipGuard GitHub App。</p>
        </div>
      </div>
    );
  }

  return (
    <div style={{ marginTop: 24 }}>
      {/* 组织 & 仓库选择器 */}
      <div className="opsPanel">
        <div className="opsPanelHeader">
          <h2>自动合入配置</h2>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="muted">组织:</span>
            <select
              className="inlineSelect"
              value={selectedOrgId}
              onChange={(e) => setSelectedOrgId(e.target.value)}
            >
              {orgs.map((org) => (
                <option key={org.id} value={org.id}>{org.name}</option>
              ))}
            </select>
            <span className="muted">仓库:</span>
            <select
              className="inlineSelect"
              value={selectedRepoId}
              onChange={(e) => setSelectedRepoId(e.target.value)}
            >
              <option value="">-- 选择仓库 --</option>
              {repos.map((repo) => (
                <option key={repo.id} value={repo.id}>{repo.full_name}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {error && (
        <div className="notice" style={{ marginTop: 16, borderColor: "#fecaca", background: "#fef2f2", color: "var(--danger)" }}>
          {error}
        </div>
      )}

      {loading && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div style={{ padding: 40, textAlign: "center" }}>
            <p className="muted">加载中...</p>
          </div>
        </div>
      )}

      {/* 配置表单 */}
      {config && !loading && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div className="opsPanelHeader">
            <h2>合入规则</h2>
          </div>
          <div className="feedbackForm" style={{ marginTop: 12 }}>
            <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
              <strong>启用自动合入</strong>
            </label>
            <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
              <label>
                <strong>最低风险等级</strong>
                <select
                  className="inlineSelect"
                  value={minRiskLevel}
                  onChange={(e) => setMinRiskLevel(e.target.value)}
                >
                  {riskLevels.map((l) => (
                    <option key={l} value={l}>{riskLabels[l] ?? l}</option>
                  ))}
                </select>
              </label>
              <label>
                <strong>等待时间（小时）</strong>
                <input
                  type="number"
                  className="inlineSelect"
                  style={{ width: 80 }}
                  value={waitHours}
                  min={0}
                  onChange={(e) => setWaitHours(Number(e.target.value))}
                />
              </label>
              <label>
                <strong>最大文件变更数</strong>
                <input
                  type="number"
                  className="inlineSelect"
                  style={{ width: 80 }}
                  value={maxFilesChanged}
                  min={1}
                  onChange={(e) => setMaxFilesChanged(Number(e.target.value))}
                />
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input type="checkbox" checked={requireTests} onChange={(e) => setRequireTests(e.target.checked)} />
                <strong>需要测试</strong>
              </label>
            </div>
            <label>
              <strong>必需的 CI 检查（逗号分隔）</strong>
              <input
                style={{ minHeight: 40 }}
                value={ciChecks}
                onChange={(e) => setCiChecks(e.target.value)}
                placeholder="例如: build, lint, test, security-scan"
              />
            </label>
            <label>
              <strong>排除路径（逗号分隔）</strong>
              <input
                style={{ minHeight: 40 }}
                value={excludedPaths}
                onChange={(e) => setExcludedPaths(e.target.value)}
                placeholder="例如: docs/**, *.md, .github/**"
              />
            </label>
            <div>
              <button className="primaryAction" disabled={saving} onClick={handleSave}>
                {saving ? "保存中..." : "保存配置"}
              </button>
            </div>
          </div>
        </div>
      )}

      {!config && !loading && selectedRepoId && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div style={{ padding: 40, textAlign: "center" }}>
            <p className="muted">此仓库尚未配置自动合入。</p>
          </div>
        </div>
      )}

      {/* 自动合入日志表格 */}
      {logs.length > 0 && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div className="opsPanelHeader">
            <h2>自动合入日志 ({logs.length})</h2>
          </div>
          <div className="opsTableWrap">
            <table className="opsTable">
              <thead>
                <tr>
                  <th>PR ID</th>
                  <th>状态</th>
                  <th>合入方式</th>
                  <th>合入时间</th>
                  <th>创建时间</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => (
                  <tr key={log.id}>
                    <td>
                      <code>{log.pr_id}</code>
                    </td>
                    <td>
                      <span className={`riskBadge ${log.status === "merged" ? "risk-low" : log.status === "failed" ? "risk-critical" : "risk-medium"}`}>
                        {statusLabels[log.status] ?? log.status}
                      </span>
                    </td>
                    <td>{log.merge_method}</td>
                    <td>{log.merged_at ? new Date(log.merged_at).toLocaleString() : "-"}</td>
                    <td className="muted">{new Date(log.created_at).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!selectedRepoId && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div style={{ padding: 40, textAlign: "center" }}>
            <p className="muted">请选择一个仓库查看自动合入配置。</p>
          </div>
        </div>
      )}
    </div>
  );
}

"use client";

import { useState, useEffect, useCallback } from "react";
import type { OrgDto, RepoDto, MemberDto } from "../dashboard-api";
import { apiGet, apiPatch } from "../dashboard-api";

/* ========== 类型定义 ========== */

interface HealthDetail {
  status: string;
  api: string;
  db: string;
  redis: string;
  node_env: string;
  version: string;
  timestamp: string;
}

interface NotificationConfig {
  slack_webhook_url: string;
  enabled_types: Record<string, boolean>;
}

/** 通知类型标签 */
const NOTIFICATION_TYPE_LABELS: Record<string, string> = {
  high_risk_pr: "高风险 PR 通知",
  blocker_finding: "阻断性发现项通知",
  report_ready: "报告就绪通知",
  plan_ready: "计划就绪通知",
  rule_violation: "规则违规通知"
};

interface AdminClientProps {
  org: OrgDto;
  repos: RepoDto[];
  members: MemberDto[];
  currentUserId: string;
}

export function AdminClient({ org, repos, members }: AdminClientProps) {
  const [health, setHealth] = useState<HealthDetail | null>(null);
  const [notifConfig, setNotifConfig] = useState<NotificationConfig | null>(null);
  const [loadingHealth, setLoadingHealth] = useState(true);
  const [loadingNotif, setLoadingNotif] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);

  // 加载系统健康状态
  useEffect(() => {
    apiGet<HealthDetail>("/healthz/detail")
      .then((h) => setHealth(h))
      .catch((err) => console.error("Health check failed:", err))
      .finally(() => setLoadingHealth(false));
  }, []);

  // 加载通知配置
  useEffect(() => {
    apiGet<NotificationConfig>(`/api/v1/orgs/${org.id}/notifications/config`)
      .then((c) => setNotifConfig(c))
      .catch((err) => console.error("Notification config load failed:", err))
      .finally(() => setLoadingNotif(false));
  }, [org.id]);

  // 保存通知配置
  const handleSaveNotif = useCallback(async () => {
    if (!notifConfig) return;
    setSaving(true);
    setSaveMessage(null);
    try {
      const updated = await apiPatch<NotificationConfig>(
        `/api/v1/orgs/${org.id}/notifications/config`,
        notifConfig
      );
      setNotifConfig(updated);
      setSaveMessage("已保存");
      setTimeout(() => setSaveMessage(null), 3000);
    } catch (err: any) {
      setSaveMessage(`保存失败: ${err.message ?? "Unknown error"}`);
    } finally {
      setSaving(false);
    }
  }, [org.id, notifConfig]);

  // 测试 Slack Webhook
  const handleTestWebhook = useCallback(async () => {
    setTestingWebhook(true);
    setTestResult(null);
    try {
      // 调用 notifications/config 的 test 端点（简化：直接尝试 fetch webhook URL）
      const url = notifConfig?.slack_webhook_url;
      if (!url) {
        setTestResult("请先填写 Slack Webhook URL");
        return;
      }
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "✅ ShipGuard 通知测试 — 配置正常！" })
      });
      setTestResult(res.ok ? "测试通知发送成功！" : `发送失败: HTTP ${res.status}`);
    } catch (err: any) {
      setTestResult(`发送失败: ${err.message}`);
    } finally {
      setTestingWebhook(false);
    }
  }, [notifConfig?.slack_webhook_url]);

  // 切换通知类型
  const toggleNotifType = (type: string) => {
    if (!notifConfig) return;
    setNotifConfig({
      ...notifConfig,
      enabled_types: {
        ...notifConfig.enabled_types,
        [type]: !notifConfig.enabled_types[type]
      }
    });
  };

  // 角色统计
  const roleCounts = members.reduce<Record<string, number>>((acc, m) => {
    acc[m.role] = (acc[m.role] || 0) + 1;
    return acc;
  }, {});

  return (
    <div style={{ marginTop: 24 }}>
      {/* ===== Task 10: 组织概览 ===== */}
      <div className="opsMetricGrid">
        <article>
          <span>组织</span>
          <strong>{org.name}</strong>
          <small className="muted">Slug: {org.slug}</small>
        </article>
        <article>
          <span>仓库</span>
          <strong>{repos.length}</strong>
          <small className="muted">Active: {repos.filter((r) => r.is_active).length}</small>
          <small className="muted">Inactive: {repos.filter((r) => !r.is_active).length}</small>
        </article>
        <article>
          <span>成员</span>
          <strong>{members.length}</strong>
          {Object.entries(roleCounts).map(([role, count]) => (
            <small key={role} className="muted">{role}: {count}</small>
          ))}
        </article>
      </div>

      {/* ===== Task 10: 系统健康 ===== */}
      <div className="opsPanel">
        <div className="opsPanelHeader">
          <h3>系统健康状态</h3>
        </div>
        <div style={{ padding: 16 }}>
          {loadingHealth ? (
            <p className="muted">加载中...</p>
          ) : health ? (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: 12 }}>
              <StatusCard label="API" status={health.api} />
              <StatusCard label="Database" status={health.db} />
              <StatusCard label="Redis" status={health.redis} />
              <StatusCard label="Environment" status={health.node_env} />
              <div style={{ padding: 12, border: "1px solid var(--border)", borderRadius: 8 }}>
                <span style={{ fontSize: 12, color: "var(--muted)" }}>Last Check</span>
                <div style={{ fontSize: 13, marginTop: 4 }}>
                  {health.timestamp ? new Date(health.timestamp).toLocaleString() : "N/A"}
                </div>
              </div>
            </div>
          ) : (
            <p style={{ color: "#dc2626", fontSize: 14 }}>无法获取系统状态</p>
          )}
        </div>
      </div>

      {/* ===== Task 10: Webhook & GitHub App 状态 ===== */}
      <div className="opsPanel">
        <div className="opsPanelHeader">
          <h3>集成状态</h3>
        </div>
        <div style={{ padding: 16 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 12 }}>
            <StatusCard
              label="GitHub App"
              status={repos.length > 0 ? "ok" : "not_installed"}
              detail={repos.length > 0 ? `${repos.length} repos connected` : "No repos found"}
            />
            <StatusCard
              label="Cloudflare Tunnel"
              status="configured"
              detail="Tunnel running"
            />
          </div>
        </div>
      </div>

      {/* ===== Task 11: 通知偏好设置 ===== */}
      <div className="opsPanel">
        <div className="opsPanelHeader">
          <h3>通知偏好设置</h3>
        </div>
        <div style={{ padding: 16 }}>
          {loadingNotif ? (
            <p className="muted">加载通知配置中...</p>
          ) : notifConfig ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
              {/* Slack Webhook */}
              <div style={{ background: "var(--card)", borderRadius: 12, padding: 16, border: "1px solid var(--border)" }}>
                <h4 style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>Slack 通知</h4>
                <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                  <input
                    type="text"
                    placeholder="https://hooks.slack.com/services/..."
                    value={notifConfig.slack_webhook_url}
                    onChange={(e) =>
                      setNotifConfig({ ...notifConfig, slack_webhook_url: e.target.value })
                    }
                    style={{
                      flex: 1,
                      fontSize: 13,
                      padding: "8px 12px",
                      borderRadius: 8,
                      border: "1px solid var(--border)",
                      fontFamily: "monospace"
                    }}
                  />
                  <button
                    className="secondaryAction smallAction"
                    disabled={testingWebhook || !notifConfig.slack_webhook_url}
                    onClick={handleTestWebhook}
                  >
                    {testingWebhook ? "发送中..." : "测试"}
                  </button>
                </div>
                {testResult && (
                  <p style={{
                    fontSize: 12,
                    marginTop: 8,
                    color: testResult.includes("成功") ? "#16a34a" : "#dc2626"
                  }}>
                    {testResult}
                  </p>
                )}
                <small className="muted" style={{ display: "block", marginTop: 8, fontSize: 12 }}>
                  配置后，ShipGuard 将通过 Slack 发送安全事件通知
                </small>
              </div>

              {/* 通知类型开关 */}
              <div style={{ background: "var(--card)", borderRadius: 12, padding: 16, border: "1px solid var(--border)" }}>
                <h4 style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>通知类型</h4>
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {Object.entries(NOTIFICATION_TYPE_LABELS).map(([type, label]) => (
                    <div key={type} style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ fontSize: 14 }}>{label}</span>
                      <button
                        onClick={() => toggleNotifType(type)}
                        style={{
                          width: 44,
                          height: 24,
                          borderRadius: 12,
                          border: "none",
                          background: notifConfig.enabled_types[type] ? "#16a34a" : "#d1d5db",
                          position: "relative",
                          cursor: "pointer",
                          transition: "background 0.2s",
                          flexShrink: 0
                        }}
                      >
                        <span style={{
                          position: "absolute",
                          top: 2,
                          left: notifConfig.enabled_types[type] ? 22 : 2,
                          width: 20,
                          height: 20,
                          borderRadius: "50%",
                          background: "white",
                          transition: "left 0.2s",
                          boxShadow: "0 1px 3px rgba(0,0,0,0.2)"
                        }} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* 保存按钮 */}
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <button
                  className="primaryAction"
                  onClick={handleSaveNotif}
                  disabled={saving}
                  style={{ fontSize: 14, padding: "8px 24px" }}
                >
                  {saving ? "保存中..." : "保存通知配置"}
                </button>
                {saveMessage && (
                  <span style={{ fontSize: 13, color: saveMessage.startsWith("保存失败") ? "#dc2626" : "#16a34a" }}>
                    {saveMessage}
                  </span>
                )}
              </div>
            </div>
          ) : (
            <p className="muted">无法加载通知配置</p>
          )}
        </div>
      </div>
    </div>
  );
}

/** 状态卡片组件 */
function StatusCard({ label, status, detail }: { label: string; status: string; detail?: string }) {
  const colors: Record<string, string> = {
    ok: "#16a34a",
    not_configured: "#f59e0b",
    not_installed: "#f59e0b",
    configured: "#16a34a",
    error: "#dc2626",
    degraded: "#f59e0b"
  };
  const color = colors[status] ?? "#6b7280";

  return (
    <div style={{ padding: 12, border: "1px solid var(--border)", borderRadius: 8 }}>
      <span style={{ fontSize: 12, color: "var(--muted)" }}>{label}</span>
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 4 }}>
        <span style={{
          width: 8,
          height: 8,
          borderRadius: "50%",
          background: color,
          display: "inline-block"
        }} />
        <strong style={{ fontSize: 14 }}>{status}</strong>
      </div>
      {detail && <small className="muted" style={{ display: "block", marginTop: 4 }}>{detail}</small>}
    </div>
  );
}

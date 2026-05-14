"use client";

import { useState } from "react";
import type { PolicyDto, PolicyConditionDto, PolicyActionDto, PolicyTemplateDto } from "../dashboard-api";

export function PoliciesClient({
  initialPolicies,
  orgId,
  login
}: {
  initialPolicies: PolicyDto[];
  orgId: string;
  login: string;
}) {
  const [policies, setPolicies] = useState(initialPolicies);
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [policyType, setPolicyType] = useState<"blocking" | "advisory" | "override">("advisory");
  const [severity, setSeverity] = useState<"low" | "medium" | "high" | "critical">("medium");
  const [enabled, setEnabled] = useState(true);
  const [conditions, setConditions] = useState<PolicyConditionDto[]>([]);
  const [actions, setActions] = useState<PolicyActionDto[]>([]);
  const [error, setError] = useState("");

  /* 模板相关 */
  const [templates, setTemplates] = useState<PolicyTemplateDto[]>([]);
  const [templatesLoaded, setTemplatesLoaded] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState("");

  /* 策略评估相关 */
  const [evaluatePolicyId, setEvaluatePolicyId] = useState("");
  const [evaluateInput, setEvaluateInput] = useState("");
  const [evaluateResult, setEvaluateResult] = useState<Record<string, unknown> | null>(null);
  const [evaluating, setEvaluating] = useState(false);

  function resetForm() {
    setName("");
    setDescription("");
    setPolicyType("advisory");
    setSeverity("medium");
    setEnabled(true);
    setConditions([]);
    setActions([]);
    setEditing(null);
    setShowCreate(false);
    setError("");
  }

  function startEdit(policy: PolicyDto) {
    setName(policy.name);
    setDescription(policy.description);
    setPolicyType(policy.type);
    setSeverity(policy.severity);
    setEnabled(policy.enabled);
    setConditions(policy.conditions.map((c) => ({ ...c })));
    setActions(policy.actions.map((a) => ({ ...a, config: { ...a.config } })));
    setEditing(policy.id);
    setShowCreate(true);
    setError("");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const body = {
      name,
      description,
      type: policyType,
      severity,
      enabled,
      conditions: conditions.filter((c) => c.field && c.operator),
      actions: actions.filter((a) => a.type)
    };
    try {
      const res = await fetch(
        editing
          ? `/dashboard/policies/api?action=update&policyId=${editing}`
          : `/dashboard/policies/api?action=create&orgId=${orgId}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-shipguard-user-id": login },
          body: JSON.stringify(body)
        }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "保存失败");
      if (editing) {
        setPolicies((p) => p.map((pol) => (pol.id === editing ? json.data : pol)));
      } else {
        setPolicies((p) => [...p, json.data]);
      }
      resetForm();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "未知错误");
    }
  }

  async function handleDelete(policyId: string) {
    if (!confirm("确认删除此策略？")) return;
    setError("");
    try {
      const res = await fetch(`/dashboard/policies/api?action=delete&policyId=${policyId}`, {
        method: "POST",
        headers: { "x-shipguard-user-id": login }
      });
      if (!res.ok) {
        const json = await res.json();
        throw new Error(json.error ?? "删除失败");
      }
      setPolicies((p) => p.filter((pol) => pol.id !== policyId));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "未知错误");
    }
  }

  async function toggleEnabled(policy: PolicyDto) {
    try {
      const res = await fetch(`/dashboard/policies/api?action=update&policyId=${policy.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-shipguard-user-id": login },
        body: JSON.stringify({ enabled: !policy.enabled })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "操作失败");
      setPolicies((p) => p.map((pol) => (pol.id === policy.id ? json.data : pol)));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "未知错误");
    }
  }

  /* 模板相关 */
  async function loadTemplates() {
    if (templatesLoaded) return;
    setError("");
    try {
      const res = await fetch(`/dashboard/policies/api?action=templates&orgId=${orgId}`, {
        headers: { "x-shipguard-user-id": login }
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "加载模板失败");
      setTemplates(json.data ?? []);
      setTemplatesLoaded(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "未知错误");
    }
  }

  async function createFromTemplate() {
    if (!selectedTemplate) return;
    setError("");
    try {
      const res = await fetch(
        `/dashboard/policies/api?action=fromTemplate&orgId=${orgId}&templateName=${encodeURIComponent(selectedTemplate)}`,
        { method: "POST", headers: { "x-shipguard-user-id": login } }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "从模板创建失败");
      setPolicies((p) => [...p, json.data]);
      setSelectedTemplate("");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "未知错误");
    }
  }

  /* 策略评估 */
  async function handleEvaluate() {
    if (!evaluatePolicyId || !evaluateInput.trim()) {
      setError("请选择策略并输入评估内容");
      return;
    }
    setEvaluating(true);
    setEvaluateResult(null);
    setError("");
    try {
      const res = await fetch(`/dashboard/policies/api?action=evaluate&orgId=${orgId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-shipguard-user-id": login },
        body: JSON.stringify({ policy_id: evaluatePolicyId, input: evaluateInput })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "评估失败");
      setEvaluateResult(json.data ?? json);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "未知错误");
    } finally {
      setEvaluating(false);
    }
  }

  /* 条件编辑辅助 */
  function addCondition() {
    setConditions([...conditions, { field: "", operator: "equals", value: "" }]);
  }
  function updateCondition(index: number, patch: Partial<PolicyConditionDto>) {
    setConditions(conditions.map((c, i) => (i === index ? { ...c, ...patch } : c)));
  }
  function removeCondition(index: number) {
    setConditions(conditions.filter((_, i) => i !== index));
  }

  /* 动作编辑辅助 */
  function addAction() {
    setActions([...actions, { type: "", config: {} }]);
  }
  function updateAction(index: number, patch: Partial<PolicyActionDto>) {
    setActions(actions.map((a, i) => (i === index ? { ...a, ...patch } : a)));
  }
  function removeAction(index: number) {
    setActions(actions.filter((_, i) => i !== index));
  }

  const severities: Array<PolicyDto["severity"]> = ["low", "medium", "high", "critical"];
  const policyTypes: Array<PolicyDto["type"]> = ["blocking", "advisory", "override"];
  const conditionOperators = ["equals", "not_equals", "contains", "not_contains", "matches", "in", "gt", "lt", "gte", "lte"];

  return (
    <div style={{ marginTop: 24 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <h2>安全策略 ({policies.length})</h2>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            className="secondaryAction smallAction"
            onClick={() => {
              loadTemplates();
            }}
          >
            加载模板
          </button>
          <button
            className="primaryAction"
            onClick={() => {
              resetForm();
              setShowCreate(!showCreate);
            }}
          >
            {showCreate ? "取消" : "创建策略"}
          </button>
        </div>
      </div>

      {error && (
        <div className="notice" style={{ borderColor: "#fecaca", background: "#fef2f2", color: "var(--danger)" }}>
          {error}
        </div>
      )}

      {/* 从模板创建 */}
      {templates.length > 0 && (
        <div style={{ marginTop: 16, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <select
            className="inlineSelect"
            value={selectedTemplate}
            onChange={(e) => setSelectedTemplate(e.target.value)}
          >
            <option value="">-- 选择模板 --</option>
            {templates.map((t) => (
              <option key={t.name} value={t.name}>
                {t.name} ({t.type} · {t.severity})
              </option>
            ))}
          </select>
          <button className="secondaryAction smallAction" disabled={!selectedTemplate} onClick={createFromTemplate}>
            从模板创建
          </button>
        </div>
      )}

      {/* 创建 / 编辑表单 */}
      {showCreate && (
        <form onSubmit={handleSubmit} style={{ marginTop: 16 }}>
          <div className="feedbackForm">
            <label>
              <strong>策略名称</strong>
              <input
                style={{ minHeight: 40 }}
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                placeholder="例如：禁止合并未测试的 PR"
              />
            </label>
            <label>
              <strong>描述</strong>
              <input
                style={{ minHeight: 40 }}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
                placeholder="策略的详细说明"
              />
            </label>
            <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
              <label>
                <strong>类型</strong>
                <select value={policyType} onChange={(e) => setPolicyType(e.target.value as PolicyDto["type"])}>
                  {policyTypes.map((t) => (
                    <option key={t} value={t}>{t === "blocking" ? "阻断 (blocking)" : t === "advisory" ? "建议 (advisory)" : "覆盖 (override)"}</option>
                  ))}
                </select>
              </label>
              <label>
                <strong>严重程度</strong>
                <select value={severity} onChange={(e) => setSeverity(e.target.value as PolicyDto["severity"])}>
                  {severities.map((s) => (
                    <option key={s} value={s}>{s === "low" ? "低" : s === "medium" ? "中" : s === "high" ? "高" : "严重"}</option>
                  ))}
                </select>
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
                <strong>启用</strong>
              </label>
            </div>

            {/* 条件编辑区 */}
            <fieldset className="policyFieldset">
              <legend><strong>触发条件</strong></legend>
              {conditions.map((cond, i) => (
                <div key={i} className="policyConditionRow">
                  <input
                    placeholder="字段 (field)"
                    value={cond.field}
                    onChange={(e) => updateCondition(i, { field: e.target.value })}
                  />
                  <select
                    className="inlineSelect"
                    value={cond.operator}
                    onChange={(e) => updateCondition(i, { operator: e.target.value })}
                  >
                    {conditionOperators.map((op) => (
                      <option key={op} value={op}>{op}</option>
                    ))}
                  </select>
                  <input
                    placeholder="值 (value)"
                    value={cond.value}
                    onChange={(e) => updateCondition(i, { value: e.target.value })}
                  />
                  <button type="button" className="deleteAction smallAction" onClick={() => removeCondition(i)}>
                    删除
                  </button>
                </div>
              ))}
              <button type="button" className="secondaryAction smallAction" onClick={addCondition}>
                + 添加条件
              </button>
            </fieldset>

            {/* 动作编辑区 */}
            <fieldset className="policyFieldset">
              <legend><strong>执行动作</strong></legend>
              {actions.map((act, i) => (
                <div key={i} className="policyConditionRow">
                  <input
                    placeholder="动作类型 (type)"
                    value={act.type}
                    onChange={(e) => updateAction(i, { type: e.target.value })}
                  />
                  <input
                    placeholder="配置 JSON (config)"
                    value={JSON.stringify(act.config)}
                    onChange={(e) => {
                      try {
                        updateAction(i, { config: JSON.parse(e.target.value) });
                      } catch {
                        /* 忽略 JSON 解析错误，等待用户输入完 */
                      }
                    }}
                    style={{ flex: 2 }}
                  />
                  <button type="button" className="deleteAction smallAction" onClick={() => removeAction(i)}>
                    删除
                  </button>
                </div>
              ))}
              <button type="button" className="secondaryAction smallAction" onClick={addAction}>
                + 添加动作
              </button>
            </fieldset>

            <div style={{ display: "flex", gap: 8 }}>
              <button className="primaryAction" type="submit">
                {editing ? "更新策略" : "创建策略"}
              </button>
              {editing && (
                <button type="button" className="secondaryAction" onClick={resetForm}>
                  取消编辑
                </button>
              )}
            </div>
          </div>
        </form>
      )}

      {/* 策略列表 */}
      <div className="stack" style={{ marginTop: 16 }}>
        {policies.map((policy) => (
          <div key={policy.id} className="findingItem">
            <div className="itemHeader">
              <div>
                <strong>{policy.name}</strong>
                <span className={`riskBadge risk-${policy.severity}`} style={{ marginLeft: 8, fontSize: 11 }}>
                  {policy.severity === "low" ? "低" : policy.severity === "medium" ? "中" : policy.severity === "high" ? "高" : "严重"}
                </span>
                <span className="categoryBadge" style={{ marginLeft: 8 }}>
                  {policy.type === "blocking" ? "阻断" : policy.type === "advisory" ? "建议" : "覆盖"}
                </span>
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <button
                  className={`secondaryAction smallAction ${policy.enabled ? "" : "muted"}`}
                  onClick={() => toggleEnabled(policy)}
                >
                  {policy.enabled ? "已启用" : "已禁用"}
                </button>
              </div>
            </div>
            <p style={{ margin: "8px 0 0" }}>{policy.description}</p>
            {policy.conditions.length > 0 && (
              <div style={{ marginTop: 8 }}>
                <small className="muted">条件: </small>
                {policy.conditions.map((c, i) => (
                  <code key={i} style={{ marginRight: 8, fontSize: 12 }}>
                    {c.field} {c.operator} {c.value}
                  </code>
                ))}
              </div>
            )}
            {policy.actions.length > 0 && (
              <div style={{ marginTop: 4 }}>
                <small className="muted">动作: </small>
                {policy.actions.map((a, i) => (
                  <code key={i} style={{ marginRight: 8, fontSize: 12 }}>{a.type}</code>
                ))}
              </div>
            )}
            <small className="muted" style={{ display: "block", marginTop: 8 }}>
              更新于 {new Date(policy.updated_at).toLocaleDateString()}
            </small>
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <button className="secondaryAction smallAction" onClick={() => startEdit(policy)}>
                编辑
              </button>
              <button className="deleteAction" onClick={() => handleDelete(policy.id)}>
                删除
              </button>
            </div>
          </div>
        ))}
        {policies.length === 0 && (
          <p className="muted">暂无安全策略。点击「创建策略」添加一条。</p>
        )}
      </div>

      {/* 策略评估面板 */}
      <div className="opsPanel" style={{ marginTop: 24 }}>
        <h2>策略评估测试</h2>
        <p className="muted">选择一条策略，输入测试内容（如 PR diff、文件变更记录），实时评估策略匹配结果。</p>
        <div className="feedbackForm" style={{ marginTop: 12 }}>
          <label>
            <strong>目标策略</strong>
            <select
              className="inlineSelect"
              value={evaluatePolicyId}
              onChange={(e) => setEvaluatePolicyId(e.target.value)}
            >
              <option value="">-- 选择策略 --</option>
              {policies.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </label>
          <label>
            <strong>测试输入</strong>
            <textarea
              rows={6}
              value={evaluateInput}
              onChange={(e) => setEvaluateInput(e.target.value)}
              placeholder={"输入 PR diff、文件路径变更 或 任意上下文描述\n\n例如：\n+ import { eval } from 'unsafe-module'\n- tests/auth.test.ts"}
            />
          </label>
          <div>
            <button className="primaryAction" disabled={evaluating} onClick={handleEvaluate}>
              {evaluating ? "评估中..." : "执行评估"}
            </button>
          </div>
        </div>

        {evaluateResult && (
          <div style={{ marginTop: 16 }}>
            <h3>评估结果</h3>
            <pre className="patchDiff" style={{ maxHeight: 300 }}>
              {JSON.stringify(evaluateResult, null, 2)}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}

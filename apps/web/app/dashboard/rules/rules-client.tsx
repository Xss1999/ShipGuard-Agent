"use client";

import { useState } from "react";
import type { RuleDto } from "../dashboard-api";

export function RulesClient({
  initialRules,
  initialCandidates,
  orgId,
  login
}: {
  initialRules: RuleDto[];
  initialCandidates: RuleDto[];
  orgId: string;
  login: string;
}) {
  const [rules, setRules] = useState(initialRules);
  const [candidates, setCandidates] = useState(initialCandidates);
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [content, setContent] = useState("");
  const [severity, setSeverity] = useState("medium");
  const [ruleType, setRuleType] = useState("custom_natural_language");
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState("");
  const [testResult, setTestResult] = useState<{
    matched_files: string[];
    keyword_matches: string[];
    total_files_tested: number;
  } | null>(null);
  const [testPaths, setTestPaths] = useState("");
  const [testing, setTesting] = useState<string | null>(null);

  function resetForm() {
    setName("");
    setDescription("");
    setContent("");
    setSeverity("medium");
    setRuleType("custom_natural_language");
    setEnabled(true);
    setEditing(null);
    setShowCreate(false);
    setError("");
  }

  function startEdit(rule: RuleDto) {
    setName(rule.name);
    setDescription(rule.description);
    setContent(rule.latest_content);
    setSeverity(rule.severity);
    setEnabled(rule.enabled);
    setEditing(rule.id);
    setShowCreate(true);
    setError("");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      const res = await fetch(
        editing
          ? `/dashboard/rules/api?action=update&ruleId=${editing}`
          : `/dashboard/rules/api?action=create&orgId=${orgId}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-shipguard-user-id": login },
          body: JSON.stringify({
            name,
            description,
            content,
            severity,
            rule_type: ruleType,
            enabled
          })
        }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed");
      if (editing) {
        setRules((r) => r.map((rule) => (rule.id === editing ? json.data : rule)));
      } else {
        setRules((r) => [...r, json.data]);
      }
      resetForm();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function toggleEnabled(rule: RuleDto) {
    try {
      const res = await fetch(`/dashboard/rules/api?action=update&ruleId=${rule.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-shipguard-user-id": login },
        body: JSON.stringify({ enabled: !rule.enabled })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed");
      setRules((r) => r.map((ru) => (ru.id === rule.id ? json.data : ru)));
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleTest(ruleId: string) {
    setTesting(ruleId);
    setTestResult(null);
    setError("");
    try {
      const paths = testPaths.split("\n").map((p) => p.trim()).filter(Boolean);
      const res = await fetch(`/dashboard/rules/api?action=test&ruleId=${ruleId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-shipguard-user-id": login },
        body: JSON.stringify({ file_paths: paths, diff: testPaths })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed");
      setTestResult(json.data);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setTesting(null);
    }
  }

  const severities = ["low", "medium", "high", "critical"];

  async function approveCandidate(rule: RuleDto) {
    try {
      const res = await fetch(`/dashboard/rules/api?action=update&ruleId=${rule.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-shipguard-user-id": login },
        body: JSON.stringify({ enabled: true })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed");
      setRules((r) => [...r, json.data]);
      setCandidates((c) => c.filter((x) => x.id !== rule.id));
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function rejectCandidate(rule: RuleDto) {
    try {
      const res = await fetch(`/dashboard/rules/api?action=update&ruleId=${rule.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-shipguard-user-id": login },
        body: JSON.stringify({ enabled: false, name: `[Dismissed] ${rule.name}` })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed");
      setCandidates((c) => c.filter((x) => x.id !== rule.id));
    } catch (err: any) {
      setError(err.message);
    }
  }

  const ruleTypesList = [
    "path_based",
    "file_pattern",
    "migration",
    "test_requirement",
    "owner_requirement",
    "security_sensitive",
    "compatibility",
    "custom_natural_language"
  ];

  return (
    <div style={{ marginTop: 24 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h2>Team Rules ({rules.length})</h2>
        <button
          className="primaryAction"
          onClick={() => {
            resetForm();
            setShowCreate(!showCreate);
          }}
        >
          {showCreate ? "Cancel" : "Create Rule"}
        </button>
      </div>

      {error && (
        <div className="notice" style={{ borderColor: "#fecaca", background: "#fef2f2", color: "var(--danger)" }}>
          {error}
        </div>
      )}

      {showCreate && (
        <form onSubmit={handleSubmit} style={{ marginTop: 16 }}>
          <div className="feedbackForm">
            <label>
              <strong>Name</strong>
              <input
                className="feedbackForm textarea"
                style={{ minHeight: 40 }}
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={128}
              />
            </label>
            <label>
              <strong>Description</strong>
              <input
                className="feedbackForm textarea"
                style={{ minHeight: 40 }}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
                maxLength={512}
              />
            </label>
            <label>
              <strong>Rule Content (natural language description)</strong>
              <textarea
                rows={4}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                required
                maxLength={2048}
              />
            </label>
            <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
              <label>
                <strong>Severity</strong>
                <select value={severity} onChange={(e) => setSeverity(e.target.value)}>
                  {severities.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label>
                <strong>Type</strong>
                <select value={ruleType} onChange={(e) => setRuleType(e.target.value)}>
                  {ruleTypesList.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
                <strong>Enabled</strong>
              </label>
            </div>
            <button className="primaryAction" type="submit">
              {editing ? "Update Rule" : "Create Rule"}
            </button>
            {editing && (
              <button type="button" className="secondaryAction" onClick={resetForm}>
                Cancel Edit
              </button>
            )}
          </div>
        </form>
      )}

      <div className="stack" style={{ marginTop: 16 }}>
        {rules.map((rule) => (
          <div key={rule.id} className="findingItem">
            <div className="itemHeader">
              <div>
                <strong>{rule.name}</strong>
                <span className="muted" style={{ marginLeft: 8 }}>{rule.rule_type}</span>
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <span className={`riskBadge risk-${rule.severity}`}>{rule.severity}</span>
                <button
                  className={`secondaryAction smallAction ${rule.enabled ? "" : "muted"}`}
                  onClick={() => toggleEnabled(rule)}
                >
                  {rule.enabled ? "Enabled" : "Disabled"}
                </button>
              </div>
            </div>
            <p style={{ margin: "8px 0 0" }}>{rule.description}</p>
            <small className="muted">
              v{rule.current_version} · Updated {new Date(rule.updated_at).toLocaleDateString()}
            </small>
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <button className="secondaryAction smallAction" onClick={() => startEdit(rule)}>
                Edit
              </button>
              <button
                className="secondaryAction smallAction"
                disabled={testing === rule.id}
                onClick={() => handleTest(rule.id)}
              >
                {testing === rule.id ? "Testing..." : "Test"}
              </button>
            </div>
          </div>
        ))}
        {rules.length === 0 && (
          <p className="muted">No custom rules configured. Click &quot;Create Rule&quot; to add one.</p>
        )}
      </div>

      {candidates.length > 0 && (
        <div style={{ marginTop: 24 }}>
          <h2>Auto-Suggested Rules ({candidates.length})</h2>
          <p className="muted">These rules were automatically generated from repeated finding patterns. Review and approve or dismiss them.</p>
          <div className="stack" style={{ marginTop: 12 }}>
            {candidates.map((rule) => (
              <div key={rule.id} className="findingItem" style={{ borderLeft: "3px solid #f59e0b" }}>
                <div className="itemHeader">
                  <div>
                    <strong>{rule.name}</strong>
                    <span className="muted" style={{ marginLeft: 8 }}>auto-generated</span>
                  </div>
                  <span className={`riskBadge risk-${rule.severity}`}>{rule.severity}</span>
                </div>
                <p style={{ margin: "8px 0 0" }}>{rule.description}</p>
                {rule.auto_source?.findingCount && (
                  <small className="muted">Based on {rule.auto_source.findingCount} accepted findings</small>
                )}
                {rule.latest_content && (
                  <pre style={{ fontSize: 12, marginTop: 8, padding: 8, background: "#f8fafc", borderRadius: 4, overflow: "auto" }}>
                    {rule.latest_content}
                  </pre>
                )}
                <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                  <button className="primaryAction smallAction" onClick={() => approveCandidate(rule)}>
                    Approve
                  </button>
                  <button className="secondaryAction smallAction" style={{ color: "#ef4444" }} onClick={() => rejectCandidate(rule)}>
                    Dismiss
                  </button>
                  <button className="secondaryAction smallAction" onClick={() => startEdit(rule)}>
                    Edit & Approve
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {testResult && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <h2>Test Result</h2>
          <p>
            <strong>Files tested:</strong> {testResult.total_files_tested} ·{" "}
            <strong>Matched:</strong> {testResult.matched_files.length} ·{" "}
            <strong>Keyword hits:</strong> {testResult.keyword_matches.length}
          </p>
          {testResult.matched_files.length > 0 && (
            <ul className="compactList">
              {testResult.matched_files.map((f) => (
                <li key={f}><code>{f}</code></li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="opsPanel" style={{ marginTop: 16 }}>
        <h2>Test File Paths</h2>
        <p className="muted">Enter file paths (one per line) to test against rules.</p>
        <textarea
          rows={4}
          value={testPaths}
          onChange={(e) => setTestPaths(e.target.value)}
          placeholder={"src/auth/login.ts\nmigrations/20260503_add_column.sql\ntests/billing.test.ts"}
        />
      </div>
    </div>
  );
}

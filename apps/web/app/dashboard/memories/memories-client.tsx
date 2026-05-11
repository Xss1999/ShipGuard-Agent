"use client";

import { useState } from "react";
import type { MemoryDto } from "../dashboard-api";

const MEMORY_TYPES = [
  { value: "rule", label: "Rule" },
  { value: "risk_path", label: "Risk Path" },
  { value: "owner_mapping", label: "Owner Mapping" },
  { value: "review_preference", label: "Review Preference" },
  { value: "module_note", label: "Module Note" },
  { value: "test_preference", label: "Test Preference" }
];

export function MemoriesClient({
  initialMemories,
  orgId,
  login
}: {
  initialMemories: MemoryDto[];
  orgId: string;
  login: string;
}) {
  const [memories, setMemories] = useState(initialMemories);
  const [showCreate, setShowCreate] = useState(false);
  const [memoryType, setMemoryType] = useState("rule");
  const [content, setContent] = useState("");
  const [scope, setScope] = useState("organization");
  const [error, setError] = useState("");
  const [filterType, setFilterType] = useState("");

  const filtered = filterType
    ? memories.filter((m) => m.memory_type === filterType)
    : memories;

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      const res = await fetch(`/dashboard/memories/api?action=create&orgId=${orgId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-shipguard-user-id": login },
        body: JSON.stringify({ memory_type: memoryType, content, scope })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed");
      setMemories((m) => [...m, json.data]);
      setShowCreate(false);
      setContent("");
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function toggleStatus(memory: MemoryDto) {
    const newStatus = memory.status === "active" ? "disabled" : "active";
    try {
      const res = await fetch(`/dashboard/memories/api?action=update&memoryId=${memory.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-shipguard-user-id": login },
        body: JSON.stringify({ status: newStatus })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed");
      setMemories((m) => m.map((mem) => (mem.id === memory.id ? json.data : mem)));
    } catch (err: any) {
      setError(err.message);
    }
  }

  return (
    <div style={{ marginTop: 24 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h2>Team Memories ({memories.length})</h2>
        <button className="primaryAction" onClick={() => setShowCreate(!showCreate)}>
          {showCreate ? "Cancel" : "Add Memory"}
        </button>
      </div>

      {error && (
        <div className="notice" style={{ borderColor: "#fecaca", background: "#fef2f2", color: "var(--danger)", marginTop: 12 }}>
          {error}
        </div>
      )}

      {showCreate && (
        <form onSubmit={handleCreate} className="feedbackForm" style={{ marginTop: 16 }}>
          <label>
            <strong>Memory Type</strong>
            <select value={memoryType} onChange={(e) => setMemoryType(e.target.value)}>
              {MEMORY_TYPES.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </select>
          </label>
          <label>
            <strong>Content</strong>
            <textarea rows={4} value={content} onChange={(e) => setContent(e.target.value)} required />
          </label>
          <label>
            <strong>Scope</strong>
            <select value={scope} onChange={(e) => setScope(e.target.value)}>
              <option value="organization">Organization</option>
              <option value="repository">Repository</option>
            </select>
          </label>
          <button className="primaryAction" type="submit">Create Memory</button>
        </form>
      )}

      <div style={{ marginTop: 16, display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button
          className={`secondaryAction smallAction ${!filterType ? "primaryAction" : ""}`}
          onClick={() => setFilterType("")}
        >
          All ({memories.length})
        </button>
        {MEMORY_TYPES.map((t) => {
          const count = memories.filter((m) => m.memory_type === t.value).length;
          return (
            <button
              key={t.value}
              className={`secondaryAction smallAction ${filterType === t.value ? "primaryAction" : ""}`}
              onClick={() => setFilterType(t.value)}
            >
              {t.label} ({count})
            </button>
          );
        })}
      </div>

      <div className="stack" style={{ marginTop: 16 }}>
        {filtered.map((memory) => (
          <div key={memory.id} className="findingItem">
            <div className="itemHeader">
              <div>
                <strong>{MEMORY_TYPES.find((t) => t.value === memory.memory_type)?.label ?? memory.memory_type}</strong>
                {memory.scope && <span className="muted" style={{ marginLeft: 8 }}>{memory.scope}</span>}
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <span className={`riskBadge ${memory.status === "active" ? "risk-low" : "risk-medium"}`}>
                  {memory.status}
                </span>
                <button className="secondaryAction smallAction" onClick={() => toggleStatus(memory)}>
                  {memory.status === "active" ? "Disable" : "Enable"}
                </button>
              </div>
            </div>
            <p style={{ margin: "8px 0 0" }}>{memory.content}</p>
            <small className="muted">
              v{memory.current_version} · Confidence: {memory.confidence.toFixed(2)} ·{" "}
              {new Date(memory.updated_at).toLocaleDateString()}
            </small>
          </div>
        ))}
        {filtered.length === 0 && (
          <p className="muted">No memories found. Click &quot;Add Memory&quot; to create one.</p>
        )}
      </div>
    </div>
  );
}

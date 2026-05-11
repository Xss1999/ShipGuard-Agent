"use client";

import { useState, useCallback } from "react";
import Link from "next/link";

interface PlanListItem {
  id: string;
  source_type: string;
  source_id: string;
  source_url: string | null;
  status: string;
  requirement_summary: string;
  repository_id: string;
  created_at: string;
  updated_at: string;
  plan_version: number;
  affected_modules: Array<{ module: string; reason: string }>;
  risk_paths: Array<{ path: string; severity: string }>;
}

const STATUS_COLORS: Record<string, string> = {
  draft: "bg-gray-100 text-gray-700",
  analyzing: "bg-blue-100 text-blue-700",
  ready: "bg-green-100 text-green-700",
  adopted: "bg-purple-100 text-purple-700",
  dismissed: "bg-red-100 text-red-700"
};

const STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  analyzing: "Analyzing",
  ready: "Ready",
  adopted: "Adopted",
  dismissed: "Dismissed"
};

const SEVERITY_COLORS: Record<string, string> = {
  low: "text-green-600",
  medium: "text-yellow-600",
  high: "text-orange-600",
  critical: "text-red-600"
};

export function PlansClient({
  orgId,
  plans,
  hasMore: initialHasMore,
  nextCursor: initialCursor,
  login,
  gid
}: {
  orgId: string;
  plans: PlanListItem[];
  hasMore: boolean;
  nextCursor: string | null;
  login: string;
  gid: number;
}) {
  const [items, setItems] = useState(plans);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [nextCursor, setNextCursor] = useState(initialCursor);
  const [loading, setLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState("");
  const [sourceFilter, setSourceFilter] = useState("");

  const fetchPlans = useCallback(
    async (cursor?: string) => {
      setLoading(true);
      try {
        const baseUrl = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:3001";
        const internalUrl = process.env.SHIPGUARD_API_INTERNAL_URL ?? baseUrl;
        const token = process.env.NEXT_PUBLIC_SHIPGUARD_INTERNAL_API_TOKEN;
        const userId = gid != null ? stableUserId("github", gid) : login;

        const params = new URLSearchParams();
        params.set("limit", "20");
        if (statusFilter) params.set("status", statusFilter);
        if (sourceFilter) params.set("source_type", sourceFilter);
        if (cursor) params.set("cursor", cursor);

        const res = await fetch(
          `${internalUrl.replace(/\/+$/, "")}/api/v1/orgs/${orgId}/plans?${params}`,
          {
            headers: {
              "X-ShipGuard-Internal-Token": token ?? "",
              "x-shipguard-user-id": userId
            },
            cache: "no-store"
          }
        );
        if (!res.ok) throw new Error("Failed to fetch plans");
        const data = await res.json();
        if (cursor) {
          setItems((prev) => [...prev, ...data.data.items]);
        } else {
          setItems(data.data.items);
        }
        setNextCursor(data.data.next_cursor);
        setHasMore(data.data.has_more);
      } catch {
      } finally {
        setLoading(false);
      }
    },
    [orgId, statusFilter, sourceFilter, login, gid]
  );

  return (
    <div>
      <div className="flex gap-3 mb-4">
        <select
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value); fetchPlans(); }}
          className="border rounded px-3 py-1.5 text-sm"
        >
          <option value="">All Status</option>
          <option value="draft">Draft</option>
          <option value="analyzing">Analyzing</option>
          <option value="ready">Ready</option>
          <option value="adopted">Adopted</option>
          <option value="dismissed">Dismissed</option>
        </select>
        <select
          value={sourceFilter}
          onChange={(e) => { setSourceFilter(e.target.value); fetchPlans(); }}
          className="border rounded px-3 py-1.5 text-sm"
        >
          <option value="">All Sources</option>
          <option value="github_issue">GitHub Issue</option>
        </select>
      </div>

      {items.length === 0 && !loading && (
        <p className="text-gray-500 text-sm py-8 text-center">
          No engineering plans yet. Create a GitHub Issue to trigger Issue-to-Plan.
        </p>
      )}

      <div className="space-y-3">
        {items.map((plan) => (
          <Link
            key={plan.id}
            href={`/dashboard/plans/${plan.id}`}
            className="block border rounded-lg p-4 hover:bg-gray-50 transition-colors"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-xs font-mono text-gray-400">#{plan.source_id}</span>
                  <span className={`text-xs px-2 py-0.5 rounded ${STATUS_COLORS[plan.status] ?? "bg-gray-100 text-gray-600"}`}>
                    {STATUS_LABELS[plan.status] ?? plan.status}
                  </span>
                  <span className="text-xs text-gray-400">{plan.source_type.replace("_", " ")}</span>
                </div>
                <p className="text-sm font-medium truncate">{plan.requirement_summary}</p>
                {plan.affected_modules.length > 0 && (
                  <div className="flex gap-1 mt-1.5 flex-wrap">
                    {plan.affected_modules.slice(0, 5).map((m) => (
                      <span key={m.module} className="text-xs bg-blue-50 text-blue-600 px-1.5 py-0.5 rounded">
                        {m.module}
                      </span>
                    ))}
                    {plan.affected_modules.length > 5 && (
                      <span className="text-xs text-gray-400">+{plan.affected_modules.length - 5} more</span>
                    )}
                  </div>
                )}
                {plan.risk_paths.length > 0 && (
                  <div className="flex gap-1 mt-1">
                    {plan.risk_paths.map((rp) => (
                      <span key={rp.path} className={`text-xs ${SEVERITY_COLORS[rp.severity] ?? "text-gray-500"}`}>
                        {rp.path} ({rp.severity})
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <span className="text-xs text-gray-400 whitespace-nowrap">
                {new Date(plan.created_at).toLocaleDateString()}
              </span>
            </div>
          </Link>
        ))}
      </div>

      {hasMore && (
        <div className="mt-4 text-center">
          <button
            onClick={() => fetchPlans(nextCursor ?? undefined)}
            disabled={loading}
            className="px-4 py-2 bg-gray-100 hover:bg-gray-200 rounded text-sm disabled:opacity-50"
          >
            {loading ? "Loading..." : "Load More"}
          </button>
        </div>
      )}
    </div>
  );
}

function stableUserId(prefix: string, value: string | number): string {
  const normalized = String(value).trim().toLowerCase().replace(/[^a-z0-9]+/g, "_");
  return `${prefix}_${normalized}`;
}

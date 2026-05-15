"use client";

import { useState, useEffect, useCallback } from "react";
import type { OrgDto } from "../dashboard-api";

/* ---- 类型定义 ---- */

interface DeliveryNode {
  id: string;
  organization_id: string;
  repository_id: string | null;
  type: string;
  name: string;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

interface DeliveryEdge {
  id: string;
  organization_id: string;
  source_node_id: string;
  target_node_id: string;
  relation_type: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

interface NodeDetail {
  node: DeliveryNode;
  downstream_dependencies: Array<{
    edge_id: string;
    relation_type: string;
    target_node_id: string;
    target_node_name: string;
    target_node_type: string;
  }>;
}

interface ImpactAnalysis {
  from_node_id: string;
  direction: string;
  max_depth: number;
  affected_nodes_count: number;
  affected_edges_count: number;
  critical_path: string[];
  blast_radius: {
    direct_count: number;
    transitive_count: number;
    total_count: number;
    by_type: Record<string, number>;
    risk_score: number;
  };
  affected_nodes: Array<{
    node_id: string;
    node_name: string;
    node_type: string;
    depth: number;
    direction: string;
  }>;
  affected_edges: Array<{
    edge_id: string;
    source_node_id: string;
    target_node_id: string;
    relation_type: string;
    depth: number;
  }>;
}

interface CriticalPath {
  from_node_id: string;
  to_node_id: string;
  exists: boolean;
  path_length: number;
  path: string[];
  edges: Array<{
    edge_id: string;
    source_node_id: string;
    target_node_id: string;
    relation_type: string;
  }>;
}

interface BlastRadius {
  node_id: string;
  blast_radius: {
    direct_count: number;
    transitive_count: number;
    total_count: number;
    by_type: Record<string, number>;
    risk_score: number;
  };
}

interface RebuildResult {
  repository_id: string;
  node_count: number;
  edge_count: number;
  status: string;
}

/* ---- 辅助函数 ---- */

type ApiAction =
  | "nodes"
  | "node-detail"
  | "edges"
  | "impact-analysis"
  | "critical-path"
  | "blast-radius"
  | "rebuild";

function fetchDgApi(orgId: string, action: ApiAction, params?: Record<string, string>, body?: unknown): Promise<unknown> {
  const sp = new URLSearchParams({ orgId, action });
  if (params) {
    Object.entries(params).forEach(([k, v]) => {
      if (v) sp.set(k, v);
    });
  }
  const url = `/dashboard/delivery-graph/api?${sp.toString()}`;
  const opts: RequestInit = body
    ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
    : { method: "GET" };

  return fetch(url, opts)
    .then((res) => {
      if (!res.ok) throw new Error(`API ${res.status}`);
      return res.json();
    })
    .then((json) => {
      if (json && typeof json === "object" && "data" in json) return json.data;
      return json;
    });
}

function riskScoreClass(score: number): string {
  if (score >= 70) return "risk-low";
  if (score >= 40) return "risk-medium";
  return "risk-critical";
}

function riskScoreLabel(score: number): string {
  if (score >= 70) return "低风险";
  if (score >= 40) return "中风险";
  return "高风险";
}

function riskColor(score: number): string {
  if (score >= 70) return "var(--accent)";
  if (score >= 40) return "var(--warning)";
  return "var(--danger)";
}

/* ---- 主组件 ---- */

type TabId = "nodes" | "edges" | "impact" | "path" | "rebuild";

export function DeliveryGraphClient({ orgs, login }: { orgs: OrgDto[]; login: string }) {
  const [selectedOrgId, setSelectedOrgId] = useState<string>(orgs[0]?.id ?? "");
  const [activeTab, setActiveTab] = useState<TabId>("nodes");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Nodes
  const [nodes, setNodes] = useState<DeliveryNode[]>([]);
  const [nodeTypeFilter, setNodeTypeFilter] = useState("");
  const [nodeDetailId, setNodeDetailId] = useState<string | null>(null);
  const [nodeDetail, setNodeDetail] = useState<NodeDetail | null>(null);

  // Edges
  const [edges, setEdges] = useState<DeliveryEdge[]>([]);
  const [edgeNodeFilter, setEdgeNodeFilter] = useState("");

  // Impact Analysis
  const [iaNodeId, setIaNodeId] = useState("");
  const [iaDirection, setIaDirection] = useState("downstream");
  const [iaMaxDepth, setIaMaxDepth] = useState("5");
  const [impactResult, setImpactResult] = useState<ImpactAnalysis | null>(null);
  const [blastRadiusResult, setBlastRadiusResult] = useState<BlastRadius | null>(null);

  // Critical Path
  const [cpFrom, setCpFrom] = useState("");
  const [cpTo, setCpTo] = useState("");
  const [cpResult, setCpResult] = useState<CriticalPath | null>(null);

  // Rebuild
  const [rebuildRepoId, setRebuildRepoId] = useState("");
  const [rebuildResult, setRebuildResult] = useState<RebuildResult | null>(null);

  /* ---- 数据加载 ---- */

  const loadNodes = useCallback(
    (orgId: string) => {
      setLoading(true);
      setError(null);
      return fetchDgApi(orgId, "nodes", { type: nodeTypeFilter || undefined, limit: "100" } as Record<string, string>)
        .then((d) => {
          const items = (d as { items?: DeliveryNode[] })?.items ?? (d as DeliveryNode[]);
          setNodes(Array.isArray(items) ? items : []);
        })
        .catch((err) => setError(err instanceof Error ? err.message : "加载节点失败"))
        .finally(() => setLoading(false));
    },
    [nodeTypeFilter]
  );

  const loadEdges = useCallback(
    (orgId: string) => {
      setLoading(true);
      setError(null);
      const params: Record<string, string> = { limit: "200" };
      if (edgeNodeFilter) params.node_id = edgeNodeFilter;
      return fetchDgApi(orgId, "edges", params)
        .then((d) => {
          const items = (d as { items?: DeliveryEdge[] })?.items ?? (d as DeliveryEdge[]);
          setEdges(Array.isArray(items) ? items : []);
        })
        .catch((err) => setError(err instanceof Error ? err.message : "加载边失败"))
        .finally(() => setLoading(false));
    },
    [edgeNodeFilter]
  );

  const loadNodeDetail = useCallback(
    (orgId: string, nodeId: string) => {
      setLoading(true);
      setError(null);
      return fetchDgApi(orgId, "node-detail", { nodeId })
        .then((d) => setNodeDetail(d as NodeDetail))
        .catch((err) => setError(err instanceof Error ? err.message : "加载节点详情失败"))
        .finally(() => setLoading(false));
    },
    []
  );

  const runImpactAnalysis = useCallback(
    (orgId: string) => {
      if (!iaNodeId) {
        setError("请输入起始节点 ID");
        return;
      }
      setLoading(true);
      setError(null);
      setImpactResult(null);
      setBlastRadiusResult(null);
      const params: Record<string, string> = {
        from: iaNodeId,
        direction: iaDirection
      };
      if (iaMaxDepth) params.maxDepth = iaMaxDepth;

      Promise.all([
        fetchDgApi(orgId, "impact-analysis", params).then((d) => setImpactResult(d as ImpactAnalysis)),
        fetchDgApi(orgId, "blast-radius", { node_id: iaNodeId }).then((d) => setBlastRadiusResult(d as BlastRadius))
      ])
        .catch((err) => setError(err instanceof Error ? err.message : "影响分析失败"))
        .finally(() => setLoading(false));
    },
    [iaNodeId, iaDirection, iaMaxDepth]
  );

  const runCriticalPath = useCallback(
    (orgId: string) => {
      if (!cpFrom || !cpTo) {
        setError("请输入起始节点和目标节点 ID");
        return;
      }
      setLoading(true);
      setError(null);
      setCpResult(null);
      return fetchDgApi(orgId, "critical-path", { from: cpFrom, to: cpTo })
        .then((d) => setCpResult(d as CriticalPath))
        .catch((err) => setError(err instanceof Error ? err.message : "关键路径分析失败"))
        .finally(() => setLoading(false));
    },
    [cpFrom, cpTo]
  );

  const runRebuild = useCallback(
    (orgId: string) => {
      if (!rebuildRepoId) {
        setError("请输入仓库 ID");
        return;
      }
      setLoading(true);
      setError(null);
      setRebuildResult(null);
      return fetchDgApi(orgId, "rebuild", {}, { repository_id: rebuildRepoId })
        .then((d) => setRebuildResult(d as RebuildResult))
        .catch((err) => setError(err instanceof Error ? err.message : "重建失败"))
        .finally(() => setLoading(false));
    },
    [rebuildRepoId]
  );

  // 初始加载
  useEffect(() => {
    if (!selectedOrgId) return;
    if (activeTab === "nodes") loadNodes(selectedOrgId);
    else if (activeTab === "edges") loadEdges(selectedOrgId);
    // impact/path/rebuild 手动触发
  }, [selectedOrgId, activeTab, loadNodes, loadEdges]);

  /* ---- 渲染 ---- */

  if (orgs.length === 0) {
    return (
      <section className="opsPanel" style={{ marginTop: 24 }}>
        <div style={{ padding: 40, textAlign: "center" }}>
          <h2>未找到组织</h2>
          <p className="muted">请先安装 ShipGuard GitHub App。</p>
        </div>
      </section>
    );
  }

  return (
    <div style={{ marginTop: 24 }}>
      {/* 组织选择器 */}
      <div className="opsPanel">
        <div className="opsPanelHeader">
          <h2>交付图</h2>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="muted">组织:</span>
            <select
              className="inlineSelect"
              value={selectedOrgId}
              onChange={(e) => {
                setSelectedOrgId(e.target.value);
                setNodeDetail(null);
                setNodeDetailId(null);
                setImpactResult(null);
                setBlastRadiusResult(null);
                setCpResult(null);
                setRebuildResult(null);
              }}
            >
              {orgs.map((org) => (
                <option key={org.id} value={org.id}>{org.name}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Tab 导航 */}
      <div className="navTabs" style={{ marginTop: 16 }}>
        {(["nodes", "edges", "impact", "path", "rebuild"] as TabId[]).map((tab) => (
          <button
            key={tab}
            className={`navTabBtn ${activeTab === tab ? "active" : ""}`}
            onClick={() => setActiveTab(tab)}
          >
            {tab === "nodes" && "交付节点"}
            {tab === "edges" && "交付边"}
            {tab === "impact" && "影响分析"}
            {tab === "path" && "关键路径"}
            {tab === "rebuild" && "重建"}
          </button>
        ))}
      </div>

      {/* 加载状态 */}
      {loading && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div style={{ padding: 60, textAlign: "center" }}>
            <p className="muted" style={{ fontSize: 16 }}>正在加载...</p>
          </div>
        </div>
      )}

      {/* 错误状态 */}
      {error && !loading && (
        <div className="notice" style={{ marginTop: 16 }}>
          <strong>操作失败：</strong>{error}
          <button
            className="smallAction"
            style={{ marginLeft: 12 }}
            onClick={() => setError(null)}
          >
            关闭
          </button>
        </div>
      )}

      {/* ===== 交付节点 Tab ===== */}
      {!loading && activeTab === "nodes" && (
        <DeliveryNodesPanel
          nodes={nodes}
          typeFilter={nodeTypeFilter}
          onTypeFilterChange={(v) => {
            setNodeTypeFilter(v);
            if (selectedOrgId) loadNodes(selectedOrgId);
          }}
          onNodeClick={(nodeId) => {
            setNodeDetailId(nodeId);
            if (selectedOrgId) loadNodeDetail(selectedOrgId, nodeId);
          }}
          nodeDetail={nodeDetail}
          nodeDetailId={nodeDetailId}
          onCloseDetail={() => { setNodeDetail(null); setNodeDetailId(null); }}
        />
      )}

      {/* ===== 交付边 Tab ===== */}
      {!loading && activeTab === "edges" && (
        <DeliveryEdgesPanel
          edges={edges}
          nodeFilter={edgeNodeFilter}
          onNodeFilterChange={(v) => {
            setEdgeNodeFilter(v);
            if (selectedOrgId) loadEdges(selectedOrgId);
          }}
        />
      )}

      {/* ===== 影响分析 Tab ===== */}
      {!loading && activeTab === "impact" && (
        <ImpactAnalysisPanel
          nodeId={iaNodeId}
          direction={iaDirection}
          maxDepth={iaMaxDepth}
          onNodeIdChange={setIaNodeId}
          onDirectionChange={setIaDirection}
          onMaxDepthChange={setIaMaxDepth}
          onAnalyze={() => selectedOrgId && runImpactAnalysis(selectedOrgId)}
          impactResult={impactResult}
          blastRadius={blastRadiusResult}
        />
      )}

      {/* ===== 关键路径 Tab ===== */}
      {!loading && activeTab === "path" && (
        <CriticalPathPanel
          from={cpFrom}
          to={cpTo}
          onFromChange={setCpFrom}
          onToChange={setCpTo}
          onAnalyze={() => selectedOrgId && runCriticalPath(selectedOrgId)}
          result={cpResult}
        />
      )}

      {/* ===== 重建 Tab ===== */}
      {!loading && activeTab === "rebuild" && (
        <RebuildPanel
          repoId={rebuildRepoId}
          onRepoIdChange={setRebuildRepoId}
          onRebuild={() => selectedOrgId && runRebuild(selectedOrgId)}
          result={rebuildResult}
        />
      )}
    </div>
  );
}

/* ===== 交付节点面板 ===== */

function DeliveryNodesPanel({
  nodes,
  typeFilter,
  onTypeFilterChange,
  onNodeClick,
  nodeDetail,
  nodeDetailId,
  onCloseDetail
}: {
  nodes: DeliveryNode[];
  typeFilter: string;
  onTypeFilterChange: (v: string) => void;
  onNodeClick: (nodeId: string) => void;
  nodeDetail: NodeDetail | null;
  nodeDetailId: string | null;
  onCloseDetail: () => void;
}) {
  const uniqueTypes = Array.from(new Set(nodes.map((n) => n.type))).sort();

  return (
    <>
      {/* 过滤器 */}
      <div className="opsPanel" style={{ marginTop: 16 }}>
        <div className="opsPanelHeader">
          <h2>交付节点</h2>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="muted">类型:</span>
            <select
              className="inlineSelect"
              value={typeFilter}
              onChange={(e) => onTypeFilterChange(e.target.value)}
            >
              <option value="">全部</option>
              {uniqueTypes.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
            <span className="muted">{nodes.length} 个节点</span>
          </div>
        </div>

        {nodes.length === 0 ? (
          <div style={{ padding: 40, textAlign: "center" }}>
            <p className="muted">暂无交付节点数据。</p>
          </div>
        ) : (
          <div className="opsTableWrap">
            <table className="opsTable">
              <thead>
                <tr>
                  <th>名称</th>
                  <th>类型</th>
                  <th>仓库 ID</th>
                  <th>创建时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {nodes.map((node) => (
                  <tr key={node.id}>
                    <td>
                      <strong>{node.name}</strong>
                      <code>{node.id}</code>
                    </td>
                    <td>
                      <span className="categoryBadge">{node.type}</span>
                    </td>
                    <td>
                      <code>{node.repository_id || "—"}</code>
                    </td>
                    <td className="muted">{new Date(node.created_at).toLocaleString("zh-CN")}</td>
                    <td>
                      <button
                        className="smallAction"
                        onClick={() => onNodeClick(node.id)}
                      >
                        查看详情
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 节点详情 */}
      {nodeDetail && nodeDetailId && (
        <NodeDetailPanel nodeDetail={nodeDetail} nodeId={nodeDetailId} onClose={onCloseDetail} />
      )}
    </>
  );
}

/* ===== 节点详情面板 ===== */

function NodeDetailPanel({
  nodeDetail,
  nodeId,
  onClose
}: {
  nodeDetail: NodeDetail;
  nodeId: string;
  onClose: () => void;
}) {
  const { node, downstream_dependencies } = nodeDetail;
  return (
    <div className="opsPanel" style={{ marginTop: 16 }}>
      <div className="opsPanelHeader">
        <h2>节点详情</h2>
        <button className="smallAction" onClick={onClose}>关闭</button>
      </div>
      <div className="dg-detail-grid">
        <dl>
          <dt>节点 ID</dt>
          <dd><code>{node.id}</code></dd>
          <dt>名称</dt>
          <dd><strong>{node.name}</strong></dd>
          <dt>类型</dt>
          <dd><span className="categoryBadge">{node.type}</span></dd>
          <dt>仓库 ID</dt>
          <dd><code>{node.repository_id || "—"}</code></dd>
          <dt>创建时间</dt>
          <dd className="muted">{new Date(node.created_at).toLocaleString("zh-CN")}</dd>
          <dt>更新时间</dt>
          <dd className="muted">{new Date(node.updated_at).toLocaleString("zh-CN")}</dd>
        </dl>
      </div>

      {downstream_dependencies.length > 0 && (
        <>
          <h3 style={{ marginTop: 20 }}>下游依赖 ({downstream_dependencies.length})</h3>
          <div className="opsTableWrap">
            <table className="opsTable">
              <thead>
                <tr>
                  <th>目标节点名称</th>
                  <th>目标节点类型</th>
                  <th>关系类型</th>
                  <th>边 ID</th>
                </tr>
              </thead>
              <tbody>
                {downstream_dependencies.map((dep) => (
                  <tr key={dep.edge_id}>
                    <td>
                      <strong>{dep.target_node_name}</strong>
                      <code>{dep.target_node_id}</code>
                    </td>
                    <td><span className="categoryBadge">{dep.target_node_type}</span></td>
                    <td><span className="roleBadge role-maintainer">{dep.relation_type}</span></td>
                    <td><code>{dep.edge_id}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

/* ===== 交付边面板 ===== */

function DeliveryEdgesPanel({
  edges,
  nodeFilter,
  onNodeFilterChange
}: {
  edges: DeliveryEdge[];
  nodeFilter: string;
  onNodeFilterChange: (v: string) => void;
}) {
  return (
    <div className="opsPanel" style={{ marginTop: 16 }}>
      <div className="opsPanelHeader">
        <h2>交付边</h2>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span className="muted">节点过滤:</span>
          <input
            className="inlineSelect"
            style={{ width: 200 }}
            type="text"
            placeholder="输入节点 ID..."
            value={nodeFilter}
            onChange={(e) => onNodeFilterChange(e.target.value)}
          />
          <span className="muted">{edges.length} 条边</span>
        </div>
      </div>

      {edges.length === 0 ? (
        <div style={{ padding: 40, textAlign: "center" }}>
          <p className="muted">暂无交付边数据。{nodeFilter ? "尝试清空过滤条件。" : ""}</p>
        </div>
      ) : (
        <div className="opsTableWrap">
          <table className="opsTable">
            <thead>
              <tr>
                <th>源节点</th>
                <th>关系类型</th>
                <th>目标节点</th>
                <th>创建时间</th>
              </tr>
            </thead>
            <tbody>
              {edges.map((edge) => (
                <tr key={edge.id}>
                  <td>
                    <strong>源</strong>
                    <code>{edge.source_node_id}</code>
                  </td>
                  <td>
                    <span className="roleBadge role-maintainer">{edge.relation_type}</span>
                  </td>
                  <td>
                    <strong>目标</strong>
                    <code>{edge.target_node_id}</code>
                  </td>
                  <td className="muted">{new Date(edge.created_at).toLocaleString("zh-CN")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ===== 影响分析面板 ===== */

function ImpactAnalysisPanel({
  nodeId,
  direction,
  maxDepth,
  onNodeIdChange,
  onDirectionChange,
  onMaxDepthChange,
  onAnalyze,
  impactResult,
  blastRadius
}: {
  nodeId: string;
  direction: string;
  maxDepth: string;
  onNodeIdChange: (v: string) => void;
  onDirectionChange: (v: string) => void;
  onMaxDepthChange: (v: string) => void;
  onAnalyze: () => void;
  impactResult: ImpactAnalysis | null;
  blastRadius: BlastRadius | null;
}) {
  return (
    <>
      {/* 输入表单 */}
      <div className="opsPanel" style={{ marginTop: 16 }}>
        <div className="opsPanelHeader">
          <h2>影响分析</h2>
        </div>
        <div className="dg-form-grid" style={{ marginTop: 12 }}>
          <div>
            <label className="muted" style={{ display: "block", marginBottom: 4, fontSize: 13, fontWeight: 600 }}>
              起始节点 ID
            </label>
            <input
              className="inlineSelect"
              style={{ width: "100%" }}
              type="text"
              placeholder="输入节点 ID..."
              value={nodeId}
              onChange={(e) => onNodeIdChange(e.target.value)}
            />
          </div>
          <div>
            <label className="muted" style={{ display: "block", marginBottom: 4, fontSize: 13, fontWeight: 600 }}>
              方向
            </label>
            <select
              className="inlineSelect"
              style={{ width: "100%" }}
              value={direction}
              onChange={(e) => onDirectionChange(e.target.value)}
            >
              <option value="downstream">下游 (downstream)</option>
              <option value="upstream">上游 (upstream)</option>
              <option value="both">双向 (both)</option>
            </select>
          </div>
          <div>
            <label className="muted" style={{ display: "block", marginBottom: 4, fontSize: 13, fontWeight: 600 }}>
              最大深度
            </label>
            <input
              className="inlineSelect"
              style={{ width: "100%" }}
              type="number"
              min="0"
              max="20"
              value={maxDepth}
              onChange={(e) => onMaxDepthChange(e.target.value)}
            />
          </div>
        </div>
        <button
          className="primaryAction"
          style={{ marginTop: 12 }}
          onClick={onAnalyze}
        >
          分析
        </button>
      </div>

      {/* 爆炸半径 */}
      {blastRadius && (
        <BlastRadiusPanel blastRadius={blastRadius} />
      )}

      {/* 影响分析结果 */}
      {impactResult && (
        <ImpactResultPanel result={impactResult} />
      )}

      {/* 空提示 */}
      {!blastRadius && !impactResult && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div style={{ padding: 40, textAlign: "center" }}>
            <p className="muted">输入节点 ID 并点击分析以查看影响分析结果。</p>
          </div>
        </div>
      )}
    </>
  );
}

/* ===== 爆炸半径面板 ===== */

function BlastRadiusPanel({ blastRadius }: { blastRadius: BlastRadius }) {
  const br = blastRadius.blast_radius;
  return (
    <div className="opsPanel" style={{ marginTop: 16 }}>
      <div className="opsPanelHeader">
        <h2>爆炸半径</h2>
        <span className="muted">节点: <code>{blastRadius.node_id}</code></span>
      </div>
      <div className="dg-metric-grid">
        <article>
          <span>直接影响</span>
          <strong>{br.direct_count}</strong>
        </article>
        <article>
          <span>传递影响</span>
          <strong>{br.transitive_count}</strong>
        </article>
        <article>
          <span>总计</span>
          <strong>{br.total_count}</strong>
        </article>
        <article>
          <span>风险评分</span>
          <strong style={{ color: riskColor(br.risk_score) }}>
            {Math.round(br.risk_score)}
            <span className={`riskBadge ${riskScoreClass(br.risk_score)}`} style={{ marginLeft: 8, fontSize: 11 }}>
              {riskScoreLabel(br.risk_score)}
            </span>
          </strong>
        </article>
      </div>
      {Object.keys(br.by_type).length > 0 && (
        <>
          <h3 style={{ marginTop: 16 }}>按类型分布</h3>
          <ul className="compactList" style={{ marginTop: 8 }}>
            {Object.entries(br.by_type).map(([type, count]) => (
              <li key={type}>
                <span className="categoryBadge">{type}</span>
                <span className="muted">{count} 个</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/* ===== 影响分析结果面板 ===== */

function ImpactResultPanel({ result }: { result: ImpactAnalysis }) {
  return (
    <div className="opsPanel" style={{ marginTop: 16 }}>
      <div className="opsPanelHeader">
        <h2>影响分析结果</h2>
        <span className="muted">
          {result.affected_nodes_count} 个受影响节点 · {result.affected_edges_count} 条边 · 深度 {result.max_depth}
        </span>
      </div>

      {/* 受影响节点 */}
      {result.affected_nodes.length > 0 && (
        <>
          <h3 style={{ marginTop: 16 }}>受影响节点</h3>
          <div className="opsTableWrap">
            <table className="opsTable">
              <thead>
                <tr>
                  <th>节点名称</th>
                  <th>类型</th>
                  <th>深度</th>
                  <th>方向</th>
                </tr>
              </thead>
              <tbody>
                {result.affected_nodes.map((n) => (
                  <tr key={n.node_id + n.depth}>
                    <td>
                      <strong>{n.node_name}</strong>
                      <code>{n.node_id}</code>
                    </td>
                    <td><span className="categoryBadge">{n.node_type}</span></td>
                    <td>{n.depth}</td>
                    <td>{n.direction}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* 受影响边 */}
      {result.affected_edges.length > 0 && (
        <>
          <h3 style={{ marginTop: 16 }}>受影响边</h3>
          <div className="opsTableWrap">
            <table className="opsTable">
              <thead>
                <tr>
                  <th>源节点</th>
                  <th>关系类型</th>
                  <th>目标节点</th>
                  <th>深度</th>
                </tr>
              </thead>
              <tbody>
                {result.affected_edges.map((e) => (
                  <tr key={e.edge_id}>
                    <td><code>{e.source_node_id}</code></td>
                    <td><span className="roleBadge role-maintainer">{e.relation_type}</span></td>
                    <td><code>{e.target_node_id}</code></td>
                    <td>{e.depth}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {result.affected_nodes.length === 0 && result.affected_edges.length === 0 && (
        <div style={{ padding: 24, textAlign: "center" }}>
          <p className="muted">未找到受影响节点或边。</p>
        </div>
      )}
    </div>
  );
}

/* ===== 关键路径面板 ===== */

function CriticalPathPanel({
  from,
  to,
  onFromChange,
  onToChange,
  onAnalyze,
  result
}: {
  from: string;
  to: string;
  onFromChange: (v: string) => void;
  onToChange: (v: string) => void;
  onAnalyze: () => void;
  result: CriticalPath | null;
}) {
  return (
    <>
      {/* 输入表单 */}
      <div className="opsPanel" style={{ marginTop: 16 }}>
        <div className="opsPanelHeader">
          <h2>关键路径</h2>
        </div>
        <div className="dg-form-grid dg-form-2col" style={{ marginTop: 12 }}>
          <div>
            <label className="muted" style={{ display: "block", marginBottom: 4, fontSize: 13, fontWeight: 600 }}>
              起始节点 ID
            </label>
            <input
              className="inlineSelect"
              style={{ width: "100%" }}
              type="text"
              placeholder="from node id..."
              value={from}
              onChange={(e) => onFromChange(e.target.value)}
            />
          </div>
          <div>
            <label className="muted" style={{ display: "block", marginBottom: 4, fontSize: 13, fontWeight: 600 }}>
              目标节点 ID
            </label>
            <input
              className="inlineSelect"
              style={{ width: "100%" }}
              type="text"
              placeholder="to node id..."
              value={to}
              onChange={(e) => onToChange(e.target.value)}
            />
          </div>
        </div>
        <button
          className="primaryAction"
          style={{ marginTop: 12 }}
          onClick={onAnalyze}
        >
          分析
        </button>
      </div>

      {/* 结果 */}
      {result && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div className="opsPanelHeader">
            <h2>关键路径结果</h2>
            <span>
              {result.exists ? (
                <span style={{ color: "var(--accent)", fontWeight: 700 }}>路径存在</span>
              ) : (
                <span style={{ color: "var(--danger)", fontWeight: 700 }}>路径不存在</span>
              )}
            </span>
          </div>

          {result.exists && (
            <>
              {/* 路径节点 */}
              <div style={{ marginTop: 12 }}>
                <span className="muted" style={{ fontSize: 13, fontWeight: 600 }}>
                  路径长度: {result.path_length}
                </span>
                <div className="dg-path-flow" style={{ marginTop: 8 }}>
                  {result.path.map((nodeId, idx) => (
                    <span key={idx} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                      {idx > 0 && <span className="muted" style={{ margin: "0 4px" }}>→</span>}
                      <code style={{ background: "#eef2f7", padding: "4px 8px", borderRadius: 4, fontSize: 12 }}>
                        {nodeId}
                      </code>
                    </span>
                  ))}
                </div>
              </div>

              {/* 路径边 */}
              {result.edges.length > 0 && (
                <>
                  <h3 style={{ marginTop: 16 }}>路径边 ({result.edges.length})</h3>
                  <div className="opsTableWrap">
                    <table className="opsTable">
                      <thead>
                        <tr>
                          <th>边 ID</th>
                          <th>源节点</th>
                          <th>关系类型</th>
                          <th>目标节点</th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.edges.map((e) => (
                          <tr key={e.edge_id}>
                            <td><code>{e.edge_id}</code></td>
                            <td><code>{e.source_node_id}</code></td>
                            <td><span className="roleBadge role-maintainer">{e.relation_type}</span></td>
                            <td><code>{e.target_node_id}</code></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      )}

      {/* 空提示 */}
      {!result && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div style={{ padding: 40, textAlign: "center" }}>
            <p className="muted">输入起始节点和目标节点 ID 以查找关键路径。</p>
          </div>
        </div>
      )}
    </>
  );
}

/* ===== 重建面板 ===== */

function RebuildPanel({
  repoId,
  onRepoIdChange,
  onRebuild,
  result
}: {
  repoId: string;
  onRepoIdChange: (v: string) => void;
  onRebuild: () => void;
  result: RebuildResult | null;
}) {
  return (
    <>
      <div className="opsPanel" style={{ marginTop: 16 }}>
        <div className="opsPanelHeader">
          <h2>重建交付图</h2>
        </div>
        <div style={{ marginTop: 12 }}>
          <label className="muted" style={{ display: "block", marginBottom: 4, fontSize: 13, fontWeight: 600 }}>
            仓库 ID
          </label>
          <input
            className="inlineSelect"
            style={{ width: 320 }}
            type="text"
            placeholder="输入仓库 ID..."
            value={repoId}
            onChange={(e) => onRepoIdChange(e.target.value)}
          />
        </div>
        <button
          className="primaryAction"
          style={{ marginTop: 12 }}
          onClick={onRebuild}
        >
          重建
        </button>
      </div>

      {result && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div className="opsPanelHeader">
            <h2>重建结果</h2>
            <span className={`riskBadge ${result.status === "completed" ? "risk-low" : "risk-medium"}`}>
              {result.status}
            </span>
          </div>
          <div className="dg-metric-grid" style={{ marginTop: 12 }}>
            <article>
              <span>仓库 ID</span>
              <code>{result.repository_id}</code>
            </article>
            <article>
              <span>节点数</span>
              <strong>{result.node_count}</strong>
            </article>
            <article>
              <span>边数</span>
              <strong>{result.edge_count}</strong>
            </article>
          </div>
        </div>
      )}

      {!result && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div style={{ padding: 40, textAlign: "center" }}>
            <p className="muted">输入仓库 ID 并点击重建以对仓库交付图进行重建。</p>
          </div>
        </div>
      )}
    </>
  );
}

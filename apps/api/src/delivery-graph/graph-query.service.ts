import { Injectable, Inject, Logger } from "@nestjs/common";
import {
  SHIPGUARD_STORE,
  ShipGuardStore,
} from "../persistence/shipguard-store.port";
import {
  DeliveryNodeRecord,
  DeliveryEdgeRecord,
  DeliveryNodeType,
  DeliveryEdgeType,
  ImpactAnalysisResult,
  AffectedNode,
  AffectedEdge,
  BlastRadius,
  SubgraphFilter,
  NodeSearchParams,
  ImpactAnalysisParams,
} from "./graph-models";

/**
 * 图查询服务（Graph Query Service）
 *
 * 提供交付图的查询能力，包括影响分析（BFS/DFS）、依赖追溯、
 * 爆炸半径计算、关键路径发现等。
 */
@Injectable()
export class GraphQueryService {
  private readonly logger = new Logger(GraphQueryService.name);

  constructor(
    @Inject(SHIPGUARD_STORE) private readonly store: ShipGuardStore
  ) {}

  // ==========================================================================
  // 影响分析（核心能力）
  // ==========================================================================

  /**
   * 执行影响分析 —— 从指定节点出发，沿依赖边进行 BFS 遍历，
   * 识别所有上游/下游受影响的节点和边。
   *
   * @param orgId 组织 ID
   * @param params 影响分析参数
   */
  async getImpactAnalysis(
    orgId: string,
    params: ImpactAnalysisParams
  ): Promise<ImpactAnalysisResult> {
    const { fromNodeId, direction, maxDepth = 3 } = params;

    this.logger.log(
      `开始影响分析: from=${fromNodeId}, direction=${direction}, maxDepth=${maxDepth}`
    );

    // 获取起始节点
    const startNode = await this.getNodeOrThrow(fromNodeId);

    const visitedNodes = new Map<string, AffectedNode>();
    const visitedEdges = new Map<string, AffectedEdge>();
    const criticalPathCandidates: string[][] = [];

    // 初始化 BFS 队列
    const queue: Array<{
      nodeId: string;
      depth: number;
      path: string[];
      direction: "upstream" | "downstream";
    }> = [];

    // 根据方向决定初始遍历方式
    const directions: Array<"upstream" | "downstream"> =
      direction === "both"
        ? ["upstream", "downstream"]
        : [direction];

    for (const dir of directions) {
      queue.push({
        nodeId: fromNodeId,
        depth: 0,
        path: [fromNodeId],
        direction: dir,
      });
    }

    // 添加起始节点
    visitedNodes.set(fromNodeId, {
      node: startNode,
      depth: 0,
      direction: "downstream",
      path: [fromNodeId],
    });

    // BFS 主循环
    while (queue.length > 0) {
      const current = queue.shift()!;

      if (current.depth >= maxDepth) {
        // 记录关键路径候选
        if (current.path.length > 1) {
          criticalPathCandidates.push([...current.path]);
        }
        continue;
      }

      // 获取相邻边和节点
      const neighbors = await this.getNeighbors(
        current.nodeId,
        current.direction
      );

      for (const { edge, neighborNode } of neighbors) {
        const edgeKey = edge.id;

        // 记录边（如果尚未访问）
        if (!visitedEdges.has(edgeKey)) {
          visitedEdges.set(edgeKey, {
            edge,
            depth: current.depth,
          });
        }

        // 记录节点（如果尚未访问，或发现的路径更短）
        const newNodePath = [...current.path, neighborNode.id];
        const existingNode = visitedNodes.get(neighborNode.id);

        if (!existingNode || existingNode.depth > current.depth + 1) {
          visitedNodes.set(neighborNode.id, {
            node: neighborNode,
            depth: current.depth + 1,
            direction: current.direction,
            path: newNodePath,
          });

          queue.push({
            nodeId: neighborNode.id,
            depth: current.depth + 1,
            path: newNodePath,
            direction: current.direction,
          });
        }
      }
    }

    // 计算爆炸半径
    const blastRadius = this.calculateBlastRadius(
      visitedNodes,
      fromNodeId
    );

    // 确定关键路径（最长路径）
    const criticalPath =
      criticalPathCandidates.length > 0
        ? criticalPathCandidates.reduce((longest, current) =>
            current.length >= longest.length ? current : longest
          )
        : [fromNodeId];

    this.logger.log(
      `影响分析完成: ${visitedNodes.size - 1} 个受影响节点, ${visitedEdges.size} 条受影响边`
    );

    return {
      affectedNodes: Array.from(visitedNodes.values()),
      affectedEdges: Array.from(visitedEdges.values()),
      criticalPath,
      blastRadius,
    };
  }

  // ==========================================================================
  // 节点依赖查询
  // ==========================================================================

  /**
   * 获取节点的直接依赖（不传递）
   *
   * @param nodeId 节点 ID
   * @param direction upstream（谁依赖我）或 downstream（我依赖谁）
   */
  async getNodeDependencies(
    nodeId: string,
    direction: "upstream" | "downstream" = "downstream"
  ): Promise<{
    node: DeliveryNodeRecord;
    dependencies: Array<{
      edge: DeliveryEdgeRecord;
      targetNode: DeliveryNodeRecord;
    }>;
  }> {
    const node = await this.getNodeOrThrow(nodeId);
    const neighbors = await this.getNeighbors(nodeId, direction);

    return {
      node,
      dependencies: neighbors.map((n) => ({
        edge: n.edge,
        targetNode: n.neighborNode,
      })),
    };
  }

  // ==========================================================================
  // 关键路径发现
  // ==========================================================================

  /**
   * 查找两个节点之间的关键路径
   *
   * 使用 BFS 寻找最短路径，同时记录边类型以便理解影响链。
   *
   * @param fromNodeId 起始节点 ID
   * @param toNodeId 目标节点 ID
   */
  async getCriticalPath(
    fromNodeId: string,
    toNodeId: string
  ): Promise<{
    path: string[];
    edges: DeliveryEdgeRecord[];
    exists: boolean;
  }> {
    this.logger.log(`查找关键路径: ${fromNodeId} → ${toNodeId}`);

    if (fromNodeId === toNodeId) {
      return { path: [fromNodeId], edges: [], exists: true };
    }

    // BFS 最短路径
    const visited = new Set<string>([fromNodeId]);
    const parentMap = new Map<string, { nodeId: string; edge: DeliveryEdgeRecord }>();
    const queue: string[] = [fromNodeId];

    while (queue.length > 0) {
      const current = queue.shift()!;

      // 获取下游邻居
      const neighbors = await this.getNeighbors(current, "downstream");

      for (const { edge, neighborNode } of neighbors) {
        if (visited.has(neighborNode.id)) continue;

        visited.add(neighborNode.id);
        parentMap.set(neighborNode.id, {
          nodeId: current,
          edge,
        });

        if (neighborNode.id === toNodeId) {
          // 找到目标，回溯路径
          const path: string[] = [];
          const edges: DeliveryEdgeRecord[] = [];
          let cursor: string | undefined = toNodeId;

          while (cursor) {
            path.unshift(cursor);
            const parent = parentMap.get(cursor);
            if (parent) {
              edges.unshift(parent.edge);
              cursor = parent.nodeId;
            } else {
              cursor = undefined;
            }
          }

          this.logger.log(
            `关键路径找到: ${path.length} 跳, ${edges.length} 条边`
          );
          return { path, edges, exists: true };
        }

        queue.push(neighborNode.id);
      }
    }

    this.logger.warn(`未找到从 ${fromNodeId} 到 ${toNodeId} 的路径`);
    return { path: [], edges: [], exists: false };
  }

  // ==========================================================================
  // 爆炸半径计算
  // ==========================================================================

  /**
   * 计算指定节点的爆炸半径
   *
   * 爆炸半径 = 修改该节点时可能影响的所有下游节点。
   * 风险评分综合考虑受影响的节点数、类型多样性、深度等因素。
   *
   * @param nodeId 节点 ID
   */
  async getBlastRadius(nodeId: string): Promise<BlastRadius> {
    // 复用影响分析的遍历逻辑，但以计算为目的
    const impactResult = await this.getImpactAnalysis(
      await this.getNodeOrg(nodeId),
      { fromNodeId: nodeId, direction: "downstream", maxDepth: 5 }
    );

    return impactResult.blastRadius;
  }

  // ==========================================================================
  // 子图查询
  // ==========================================================================

  /**
   * 获取过滤后的子图
   *
   * @param orgId 组织 ID
   * @param filters 过滤条件
   */
  async getSubgraph(
    orgId: string,
    filters: SubgraphFilter = {}
  ): Promise<{
    nodes: DeliveryNodeRecord[];
    edges: DeliveryEdgeRecord[];
  }> {
    this.logger.log(`获取子图: org=${orgId}, filters=${JSON.stringify(filters)}`);

    // 获取组织下所有节点
    let nodes = await this.store.listDeliveryNodes(orgId, {}) as DeliveryNodeRecord[];

    // 获取组织下所有边
    let edges = await this.store.listDeliveryEdges(orgId, {}) as DeliveryEdgeRecord[];

    // 应用节点类型过滤
    if (filters.nodeTypes && filters.nodeTypes.length > 0) {
      const allowedTypes = new Set(filters.nodeTypes);
      const allowedNodeIds = new Set(
        nodes
          .filter((n) => allowedTypes.has(n.type))
          .map((n) => n.id)
      );

      // 如果指定了 excludeNodeIds，排除这些节点
      const excludedIds = new Set(filters.excludeNodeIds ?? []);
      nodes = nodes.filter(
        (n) => allowedTypes.has(n.type) && !excludedIds.has(n.id)
      );

      // 只保留两端节点都在过滤结果中的边（除非边的一端在排除列表中）
      edges = edges.filter((e) => {
        // 根据 maxDepth 裁剪边：如果请求了 maxDepth，就保留所有合法边让调用方自行遍历
        if (filters.edgeTypes && filters.edgeTypes.length > 0) {
          if (!filters.edgeTypes.includes(e.relationType)) return false;
        }
        return (
          allowedNodeIds.has(e.sourceNodeId) ||
          allowedNodeIds.has(e.targetNodeId)
        );
      });
    } else if (filters.edgeTypes && filters.edgeTypes.length > 0) {
      const allowedEdgeTypes = new Set(filters.edgeTypes);
      edges = edges.filter((e) => allowedEdgeTypes.has(e.relationType));
    }

    this.logger.log(`子图返回: ${nodes.length} 个节点, ${edges.length} 条边`);
    return { nodes, edges };
  }

  // ==========================================================================
  // 节点搜索
  // ==========================================================================

  /**
   * 全文搜索节点
   *
   * @param orgId 组织 ID
   * @param params 搜索参数
   */
  async searchNodes(
    orgId: string,
    params: NodeSearchParams
  ): Promise<{
    items: DeliveryNodeRecord[];
    nextCursor: string | null;
    hasMore: boolean;
  }> {
    const { query, type, cursor, limit = 20 } = params;
    this.logger.log(`搜索节点: org=${orgId}, query="${query}", type=${type ?? "all"}`);

    // 从 store 获取节点并按类型预过滤
    let nodes = await this.store.listDeliveryNodes(orgId, { type: type as (string | undefined) }) as DeliveryNodeRecord[];

    // 客户端名称过滤（store 的 listDeliveryNodes 不做模糊搜索）
    const lowerQuery = query.toLowerCase();
    let filtered = nodes.filter((n) => {
      const nameMatch = n.name.toLowerCase().includes(lowerQuery);
      const typeMatch = !type || n.type === type;
      return nameMatch && typeMatch;
    });

    // 分页
    let startIndex = 0;
    if (cursor) {
      const cursorIndex = filtered.findIndex((n) => n.id === cursor);
      if (cursorIndex >= 0) {
        startIndex = cursorIndex + 1;
      }
    }

    const page = filtered.slice(startIndex, startIndex + limit);
    const hasMore = startIndex + limit < filtered.length;
    const nextCursor = hasMore ? page[page.length - 1]?.id ?? null : null;

    return {
      items: page,
      nextCursor,
      hasMore,
    };
  }

  // ==========================================================================
  // 私有辅助方法
  // ==========================================================================

  /**
   * 获取节点或其抛出异常
   */
  private async getNodeOrThrow(nodeId: string): Promise<DeliveryNodeRecord> {
    const node = await this.store.getDeliveryNode(nodeId) as DeliveryNodeRecord | null;

    if (!node) {
      throw new Error(`未找到节点: ${nodeId}`);
    }
    return node;
  }

  /**
   * 获取节点的相邻节点和边
   *
   * @param nodeId 当前节点 ID
   * @param direction 遍历方向
   */
  private async getNeighbors(
    nodeId: string,
    direction: "upstream" | "downstream"
  ): Promise<
    Array<{
      edge: DeliveryEdgeRecord;
      neighborNode: DeliveryNodeRecord;
    }>
  > {
    // 获取节点以确定其组织 ID
    const node = await this.getNodeOrThrow(nodeId);
    const allEdges = await this.store.listDeliveryEdges(node.organizationId) as DeliveryEdgeRecord[];

    // 筛选与该节点相关的边
    const edges = allEdges.filter(
      (e) => e.sourceNodeId === nodeId || e.targetNodeId === nodeId
    );

    const result: Array<{
      edge: DeliveryEdgeRecord;
      neighborNode: DeliveryNodeRecord;
    }> = [];

    for (const edge of edges) {
      let neighborId: string | null = null;

      if (direction === "downstream" && edge.sourceNodeId === nodeId) {
        // 下游：我作为源，目标节点是我的下游
        neighborId = edge.targetNodeId;
      } else if (direction === "upstream" && edge.targetNodeId === nodeId) {
        // 上游：我作为目标，源节点是我的上游
        neighborId = edge.sourceNodeId;
      }

      if (neighborId) {
        try {
          const neighborNode = await this.getNodeOrThrow(neighborId);
          result.push({ edge, neighborNode });
        } catch (err) {
          // 邻居节点不存在（脏数据），跳过
          this.logger.warn(`邻居节点 ${neighborId} 不存在，跳过`, err);
        }
      }
    }

    return result;
  }

  /**
   * 获取节点所属组织 ID
   */
  private async getNodeOrg(nodeId: string): Promise<string> {
    const node = await this.getNodeOrThrow(nodeId);
    return node.organizationId;
  }

  /**
   * 计算爆炸半径
   */
  private calculateBlastRadius(
    visitedNodes: Map<string, AffectedNode>,
    fromNodeId: string
  ): BlastRadius {
    // 排除起始节点自己
    const affectedEntries = Array.from(visitedNodes.entries()).filter(
      ([id]) => id !== fromNodeId
    );

    const directCount = affectedEntries.filter(
      ([, n]) => n.depth === 1
    ).length;
    const transitiveCount = affectedEntries.filter(
      ([, n]) => n.depth >= 2
    ).length;
    const totalCount = affectedEntries.length;

    // 按类型分组
    const byType: Record<string, number> = {};
    for (const [, n] of affectedEntries) {
      byType[n.node.type] = (byType[n.node.type] ?? 0) + 1;
    }

    // 风险评分计算
    // 基础分：总节点数 × 10（上限 50）
    let riskScore = Math.min(totalCount * 10, 50);
    // 深度惩罚：有更深层依赖加 20
    if (transitiveCount > 0) riskScore += 20;
    // 类型多样性：涉及 3 种以上类型加 15
    if (Object.keys(byType).length >= 3) riskScore += 15;
    // 关键类型重叠：涉及 service + db_schema 加 15
    if (byType[DeliveryNodeType.SERVICE] && byType[DeliveryNodeType.DB_SCHEMA]) {
      riskScore += 15;
    }
    riskScore = Math.min(riskScore, 100);

    return {
      directCount,
      transitiveCount,
      totalCount,
      byType,
      riskScore,
    };
  }
}

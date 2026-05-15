import {
  Controller,
  Get,
  Post,
  Param,
  Query,
  Req,
  Body,
  NotFoundException,
  BadRequestException,
  Logger,
} from "@nestjs/common";
import { Request } from "express";
import { apiOk } from "../common/api-response";
import { RequirePermission } from "../authz/rbac.guard";
import { GraphBuilderService } from "./graph-builder.service";
import { GraphQueryService } from "./graph-query.service";
import {
  DeliveryNodeType,
  DeliveryEdgeType,
  ImpactAnalysisParams,
  NodeSearchParams,
  SubgraphFilter,
} from "./graph-models";

/** 分页默认值 */
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

/**
 * 交付图控制器（Delivery Graph Controller）
 *
 * 提供交付图的 RESTful API 端点，支持节点/边查询、影响分析、
 * 图重建等操作。所有端点需要认证和授权。
 */
@Controller()
export class DeliveryGraphController {
  private readonly logger = new Logger(DeliveryGraphController.name);

  constructor(
    private readonly graphBuilder: GraphBuilderService,
    private readonly graphQuery: GraphQueryService
  ) {}

  // ==========================================================================
  // 节点查询
  // ==========================================================================

  /** 列出/搜索交付图节点 */
  @Get("/api/v1/orgs/:orgId/delivery-graph/nodes")
  @RequirePermission("report:read")
  async listNodes(
    @Param("orgId") orgId: string,
    @Query("query") query?: string,
    @Query("type") type?: DeliveryNodeType,
    @Query("limit") limitStr?: string,
    @Query("cursor") cursor?: string,
    @Req() request?: Request
  ): Promise<unknown> {
    const limit = this.parseLimit(limitStr);

    if (query) {
      // 全文搜索
      const params: NodeSearchParams = {
        query,
        type,
        cursor,
        limit,
      };
      const result = await this.graphQuery.searchNodes(orgId, params);
      return apiOk(result, request!);
    }

    // 否则使用子图查询（获取所有或按类型过滤）
    const filter: SubgraphFilter = {};
    if (type) {
      filter.nodeTypes = [type];
    }

    const subgraph = await this.graphQuery.getSubgraph(orgId, filter);

    // 客户端分页
    let startIndex = 0;
    if (cursor) {
      const cursorIndex = subgraph.nodes.findIndex((n) => n.id === cursor);
      if (cursorIndex >= 0) startIndex = cursorIndex + 1;
    }

    const page = subgraph.nodes.slice(startIndex, startIndex + limit);
    const hasMore = startIndex + limit < subgraph.nodes.length;

    return apiOk(
      {
        items: page,
        next_cursor: hasMore ? page[page.length - 1]?.id ?? null : null,
        has_more: hasMore,
      },
      request!
    );
  }

  /** 获取单个节点详情 */
  @Get("/api/v1/orgs/:orgId/delivery-graph/nodes/:nodeId")
  @RequirePermission("report:read")
  async getNode(
    @Param("orgId") orgId: string,
    @Param("nodeId") nodeId: string,
    @Req() request?: Request
  ): Promise<unknown> {
    // 通过依赖查询获取节点及其直接依赖
    try {
      const result = await this.graphQuery.getNodeDependencies(
        nodeId,
        "downstream"
      );
      return apiOk(
        {
          node: result.node,
          downstream_dependencies: result.dependencies.map((d) => ({
            edge_id: d.edge.id,
            relation_type: d.edge.relationType,
            target_node_id: d.targetNode.id,
            target_node_name: d.targetNode.name,
            target_node_type: d.targetNode.type,
          })),
        },
        request!
      );
    } catch (err: any) {
      if (err?.message?.includes("未找到节点")) {
        throw new NotFoundException(`节点 ${nodeId} 不存在`);
      }
      throw err;
    }
  }

  // ==========================================================================
  // 边查询
  // ==========================================================================

  /** 列出/查询交付图边 */
  @Get("/api/v1/orgs/:orgId/delivery-graph/edges")
  @RequirePermission("report:read")
  async listEdges(
    @Param("orgId") orgId: string,
    @Query("type") edgeType?: DeliveryEdgeType,
    @Query("node_id") nodeId?: string,
    @Query("limit") limitStr?: string,
    @Query("cursor") cursor?: string,
    @Req() request?: Request
  ): Promise<unknown> {
    const limit = this.parseLimit(limitStr);

    // 如果指定了 node_id，获取与该节点相关的所有边
    if (nodeId) {
      const deps = await this.graphQuery.getNodeDependencies(nodeId, "downstream");
      const edges = deps.dependencies.map((d) => d.edge);

      // 按类型过滤
      let filtered = edgeType
        ? edges.filter((e) => e.relationType === edgeType)
        : edges;

      // 客户端分页
      let startIndex = 0;
      if (cursor) {
        const cursorIndex = filtered.findIndex((e) => e.id === cursor);
        if (cursorIndex >= 0) startIndex = cursorIndex + 1;
      }

      const page = filtered.slice(startIndex, startIndex + limit);
      const hasMore = startIndex + limit < filtered.length;

      return apiOk(
        {
          items: page,
          next_cursor: hasMore ? page[page.length - 1]?.id ?? null : null,
          has_more: hasMore,
        },
        request!
      );
    }

    // 否则返回组织下所有边（按类型过滤）
    const filter: SubgraphFilter = {};
    if (edgeType) {
      filter.edgeTypes = [edgeType];
    }

    const subgraph = await this.graphQuery.getSubgraph(orgId, filter);

    // 客户端分页
    let startIndex = 0;
    if (cursor) {
      const cursorIndex = subgraph.edges.findIndex((e) => e.id === cursor);
      if (cursorIndex >= 0) startIndex = cursorIndex + 1;
    }

    const page = subgraph.edges.slice(startIndex, startIndex + limit);
    const hasMore = startIndex + limit < subgraph.edges.length;

    return apiOk(
      {
        items: page,
        next_cursor: hasMore ? page[page.length - 1]?.id ?? null : null,
        has_more: hasMore,
      },
      request!
    );
  }

  // ==========================================================================
  // 影响分析
  // ==========================================================================

  /**
   * 执行影响分析
   *
   * 从指定节点出发，沿依赖边进行 BFS 遍历，识别所有受影响的节点和边。
   *
   * @example
   * GET /api/v1/orgs/:orgId/delivery-graph/impact-analysis?from=dnode_abc&direction=downstream&maxDepth=3
   */
  @Get("/api/v1/orgs/:orgId/delivery-graph/impact-analysis")
  @RequirePermission("report:read")
  async impactAnalysis(
    @Param("orgId") orgId: string,
    @Query("from") fromNodeId: string,
    @Query("direction") directionRaw: string,
    @Query("maxDepth") maxDepthStr?: string,
    @Req() request?: Request
  ): Promise<unknown> {
    // 参数校验
    if (!fromNodeId || fromNodeId.trim().length === 0) {
      throw new BadRequestException("from 参数为必填项，请指定起始节点 ID");
    }

    const direction = this.parseDirection(directionRaw);
    if (!direction) {
      throw new BadRequestException(
        `direction 参数无效: "${directionRaw}"，有效值: upstream, downstream, both`
      );
    }

    let maxDepth = 3;
    if (maxDepthStr) {
      maxDepth = parseInt(maxDepthStr, 10);
      if (isNaN(maxDepth) || maxDepth < 1) {
        throw new BadRequestException(
          `maxDepth 必须为正整数，当前值: ${maxDepthStr}`
        );
      }
      if (maxDepth > 10) {
        throw new BadRequestException("maxDepth 不能超过 10");
      }
    }

    // 校验起始节点是否存在
    try {
      await this.graphQuery.getNodeDependencies(fromNodeId, "downstream");
    } catch (err) {
      this.logger.warn(`起始节点 ${fromNodeId} 不存在`, err);
      throw new NotFoundException(`起始节点 ${fromNodeId} 不存在`);
    }

    const params: ImpactAnalysisParams = {
      fromNodeId: fromNodeId.trim(),
      direction: direction as "upstream" | "downstream" | "both",
      maxDepth,
    };

    const result = await this.graphQuery.getImpactAnalysis(orgId, params);

    return apiOk(
      {
        from_node_id: fromNodeId,
        direction,
        max_depth: maxDepth,
        affected_nodes_count: result.affectedNodes.length,
        affected_edges_count: result.affectedEdges.length,
        critical_path: result.criticalPath,
        blast_radius: result.blastRadius,
        affected_nodes: result.affectedNodes.map((an) => ({
          node_id: an.node.id,
          node_name: an.node.name,
          node_type: an.node.type,
          depth: an.depth,
          direction: an.direction,
        })),
        affected_edges: result.affectedEdges.map((ae) => ({
          edge_id: ae.edge.id,
          source_node_id: ae.edge.sourceNodeId,
          target_node_id: ae.edge.targetNodeId,
          relation_type: ae.edge.relationType,
          depth: ae.depth,
        })),
      },
      request!
    );
  }

  // ==========================================================================
  // 图重建
  // ==========================================================================

  /**
   * 触发完整图重建
   *
   * 扫描指定仓库的源码，重新提取节点和边，覆盖现有图数据。
   */
  @Post("/api/v1/orgs/:orgId/delivery-graph/rebuild")
  @RequirePermission("repo:write")
  async rebuildGraph(
    @Param("orgId") orgId: string,
    @Body() body: { repository_id?: string; cwd?: string },
    @Req() request?: Request
  ): Promise<unknown> {
    if (!body.repository_id || body.repository_id.trim().length === 0) {
      throw new BadRequestException(
        "repository_id 为必填项，请指定要重建测试图的仓库 ID"
      );
    }

    const repoId = body.repository_id.trim();
    const cwd = body.cwd?.trim() || process.cwd();

    this.graphBuilder["logger"].log(
      `手动触发交付图重建: org=${orgId}, repo=${repoId}, cwd=${cwd}`
    );

    const result = await this.graphBuilder.buildGraphFromRepository(
      orgId,
      repoId,
      cwd
    );

    return apiOk(
      {
        repository_id: repoId,
        node_count: result.nodeCount,
        edge_count: result.edgeCount,
        status: "completed",
      },
      request!
    );
  }

  // ==========================================================================
  // 关键路径查询
  // ==========================================================================

  /** 查找两个节点之间的关键路径 */
  @Get("/api/v1/orgs/:orgId/delivery-graph/critical-path")
  @RequirePermission("report:read")
  async criticalPath(
    @Param("orgId") orgId: string,
    @Query("from") fromNodeId: string,
    @Query("to") toNodeId: string,
    @Req() request?: Request
  ): Promise<unknown> {
    if (!fromNodeId || !toNodeId) {
      throw new BadRequestException("from 和 to 参数均为必填项");
    }

    const result = await this.graphQuery.getCriticalPath(fromNodeId, toNodeId);

    return apiOk(
      {
        from_node_id: fromNodeId,
        to_node_id: toNodeId,
        exists: result.exists,
        path_length: result.path.length,
        path: result.path,
        edges: result.edges.map((e) => ({
          edge_id: e.id,
          source_node_id: e.sourceNodeId,
          target_node_id: e.targetNodeId,
          relation_type: e.relationType,
        })),
      },
      request!
    );
  }

  // ==========================================================================
  // 爆炸半径查询
  // ==========================================================================

  /** 计算指定节点的爆炸半径 */
  @Get("/api/v1/orgs/:orgId/delivery-graph/blast-radius")
  @RequirePermission("report:read")
  async blastRadius(
    @Param("orgId") orgId: string,
    @Query("node_id") nodeId: string,
    @Req() request?: Request
  ): Promise<unknown> {
    if (!nodeId) {
      throw new BadRequestException("node_id 参数为必填项");
    }

    const result = await this.graphQuery.getBlastRadius(nodeId);

    return apiOk(
      {
        node_id: nodeId,
        blast_radius: result,
      },
      request!
    );
  }

  // ==========================================================================
  // 私有辅助方法
  // ==========================================================================

  /**
   * 解析分页 limit 参数
   */
  private parseLimit(limitStr?: string): number {
    if (!limitStr) return DEFAULT_PAGE_SIZE;
    const limit = parseInt(limitStr, 10);
    if (isNaN(limit) || limit < 1) return DEFAULT_PAGE_SIZE;
    return Math.min(limit, MAX_PAGE_SIZE);
  }

  /**
   * 解析遍历方向参数
   */
  private parseDirection(
    raw: string
  ): "upstream" | "downstream" | "both" | null {
    if (!raw) return null;
    const normalized = raw.trim().toLowerCase();
    if (["upstream", "downstream", "both"].includes(normalized)) {
      return normalized as "upstream" | "downstream" | "both";
    }
    return null;
  }
}

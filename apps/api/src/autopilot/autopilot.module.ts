// ============================================================================
// P7 Autopilot 模块 — 自动推进、环境管理、交付策略优化、自动回滚
// F30: AutoProgressionEngine + AutopilotController (Gate 管理 API)
// F31: AnomalyDetector + RollbackController + RollbackApiController (自动回滚)
// F32: EnvironmentManager + PromotionEngine + PromotionApiController
// F33: DeliveryAnalytics + StrategyOptimizer + AnalyticsApiController
// ============================================================================

import { Module } from "@nestjs/common";
import { PolicyEngineModule } from "../policy-engine/policy-engine.module";
import { DeliveryWorkflowModule } from "../delivery-workflow/delivery-workflow.module";
import { AutoProgressionEngine } from "./auto-progression-engine";
import { AutopilotController } from "./autopilot.controller";
import { EnvironmentManager } from "./environment-manager";
import { PromotionEngine } from "./promotion-engine";
import { PromotionApiController } from "./promotion-api.controller";
// F31: 自动回滚
import { AnomalyDetector } from "./anomaly-detector";
import { RollbackController } from "./rollback-controller";
import { RollbackApiController } from "./rollback-api.controller";
// F33: 交付策略学习与优化
import { DeliveryAnalytics } from "./delivery-analytics";
import { StrategyOptimizer } from "./strategy-optimizer";
import { AnalyticsApiController } from "./analytics-api.controller";

@Module({
  imports: [PolicyEngineModule, DeliveryWorkflowModule],
  controllers: [
    AutopilotController,
    PromotionApiController,
    // F31: 回滚 API
    RollbackApiController,
    // F33: 交付分析 API
    AnalyticsApiController,
  ],
  providers: [
    // F30: Auto-Progression
    AutoProgressionEngine,
    // F31: 自动回滚
    AnomalyDetector,
    RollbackController,
    // F32: Multi-Environment Promotion
    EnvironmentManager,
    PromotionEngine,
    // F33: 交付策略学习与优化
    DeliveryAnalytics,
    StrategyOptimizer,
  ],
  exports: [
    AutoProgressionEngine,
    EnvironmentManager,
    PromotionEngine,
    // F31: 导出供外部使用
    RollbackController,
    // F33: 导出供其他模块使用
    DeliveryAnalytics,
    StrategyOptimizer,
  ],
})
export class AutopilotModule {}

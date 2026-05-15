import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Test, TestingModule } from "@nestjs/testing";
import { BadRequestException } from "@nestjs/common";
import { Request } from "express";
import { AutopilotController } from "./autopilot.controller";
import { AutoProgressionEngine } from "./auto-progression-engine";
import { REQUIRE_PERMISSION_KEY } from "../authz/rbac.guard";
import type { GateApproval, AutopilotConfig } from "./autopilot-models";
import { getDefaultGateStrategyConfig } from "./autopilot-models";

function mockRequest(headers?: Record<string, string>): Request {
  return { headers: { ...headers } } as Request;
}

/** 创建 Gate 审批 fixture */
function makeGate(overrides: Partial<GateApproval> = {}): GateApproval {
  return {
    gateType: "release_gate",
    workflowId: "wf_test_001",
    stepName: "merge",
    status: "pending",
    requestedAt: new Date("2026-05-10T10:00:00Z"),
    ...overrides,
  };
}

/** 创建 AutopilotConfig fixture */
function makeConfig(orgId: string): AutopilotConfig {
  return {
    orgId,
    gateStrategy: getDefaultGateStrategyConfig(),
    version: 1,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
  };
}

describe("AutopilotController", () => {
  let controller: AutopilotController;
  let mockEngine: Record<string, any>;

  beforeEach(async () => {
    mockEngine = {
      getPendingGates: async (_orgId: string) => [] as GateApproval[],
      approveGate: async (
        _workflowId: string,
        _stepName: string,
        _approvedBy: string,
        _reason?: string
      ) => {},
      rejectGate: async (
        _workflowId: string,
        _stepName: string,
        _rejectedBy: string,
        _reason: string
      ) => {},
      getConfig: (orgId: string) => makeConfig(orgId),
      updateConfig: (orgId: string, _updates: any) => ({
        ...makeConfig(orgId),
        version: 2,
        updatedAt: new Date("2026-05-15T00:00:00Z"),
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AutopilotController],
      providers: [
        { provide: AutoProgressionEngine, useValue: mockEngine },
      ],
    }).compile();
    controller = module.get<AutopilotController>(AutopilotController);
  });

  // ─── getPendingGates ─────────────────────────────────────────────────
  describe("getPendingGates (GET /api/v1/orgs/:orgId/autopilot/gates)", () => {
    it("returns empty list when no pending gates", async () => {
      const result = (await controller.getPendingGates("org_acme", mockRequest())) as {
        data: { items: unknown[]; total: number };
      };
      assert.equal(result.data.items.length, 0);
      assert.equal(result.data.total, 0);
    });

    it("returns pending gates with DTO fields", async () => {
      mockEngine.getPendingGates = async () => [
        makeGate({ gateType: "release_gate", stepName: "merge" }),
        makeGate({ gateType: "high_risk_gate", workflowId: "wf_test_002", stepName: "release_guard" }),
      ];

      const result = (await controller.getPendingGates("org_acme", mockRequest())) as {
        data: { items: any[]; total: number };
      };
      assert.equal(result.data.items.length, 2);
      assert.equal(result.data.total, 2);

      const first = result.data.items[0];
      assert.equal(first.gate_type, "release_gate");
      assert.equal(first.status, "pending");
      assert.equal(typeof first.requested_at, "string");
      assert.equal(first.responded_at, null);
    });
  });

  // ─── approveGate ─────────────────────────────────────────────────────
  describe("approveGate (POST /api/v1/orgs/:orgId/autopilot/gates/approve)", () => {
    it("approves a gate successfully", async () => {
      const result = (await controller.approveGate(
        "org_acme",
        { workflow_id: "wf_test_001", step_name: "merge", reason: "looks good" },
        mockRequest()
      )) as { data: Record<string, unknown> };
      assert.equal(result.data.approved, true);
      assert.equal(result.data.workflow_id, "wf_test_001");
      assert.equal(result.data.step_name, "merge");
    });

    it("throws when workflow_id is missing", async () => {
      await assert.rejects(
        () => controller.approveGate("org_acme", { workflow_id: "", step_name: "merge" }, mockRequest()),
        BadRequestException
      );
    });

    it("throws when step_name is missing", async () => {
      await assert.rejects(
        () => controller.approveGate("org_acme", { workflow_id: "wf_test_001", step_name: "" }, mockRequest()),
        BadRequestException
      );
    });

    it("uses system as approvedBy when user not set", async () => {
      let capturedApprovedBy: string | undefined;
      mockEngine.approveGate = async (
        _wf: string,
        _step: string,
        approvedBy: string,
        _reason?: string
      ) => {
        capturedApprovedBy = approvedBy;
      };

      await controller.approveGate(
        "org_acme",
        { workflow_id: "wf_test_001", step_name: "merge" },
        mockRequest()
      );
      assert.equal(capturedApprovedBy, "system");
    });
  });

  // ─── rejectGate ──────────────────────────────────────────────────────
  describe("rejectGate (POST /api/v1/orgs/:orgId/autopilot/gates/reject)", () => {
    it("rejects a gate successfully", async () => {
      const result = (await controller.rejectGate(
        "org_acme",
        { workflow_id: "wf_test_001", step_name: "merge", reason: "not safe" },
        mockRequest()
      )) as { data: Record<string, unknown> };
      assert.equal(result.data.rejected, true);
      assert.equal(result.data.workflow_id, "wf_test_001");
      assert.equal(result.data.step_name, "merge");
    });

    it("throws when reason is missing", async () => {
      await assert.rejects(
        () => controller.rejectGate(
          "org_acme",
          { workflow_id: "wf_test_001", step_name: "merge", reason: "" },
          mockRequest()
        ),
        BadRequestException
      );
    });

    it("throws when reason is whitespace only", async () => {
      await assert.rejects(
        () => controller.rejectGate(
          "org_acme",
          { workflow_id: "wf_test_001", step_name: "merge", reason: "   " },
          mockRequest()
        ),
        BadRequestException
      );
    });
  });

  // ─── getConfig ───────────────────────────────────────────────────────
  describe("getConfig (GET /api/v1/orgs/:orgId/autopilot/config)", () => {
    it("returns autopilot config for an org", async () => {
      const result = (await controller.getConfig("org_acme", mockRequest())) as {
        data: Record<string, unknown>;
      };
      assert.equal(result.data.org_id, "org_acme");
      assert.equal(result.data.version, 1);
      assert.ok(result.data.gate_strategy);
      const gs = result.data.gate_strategy as Record<string, unknown>;
      assert.equal(gs.release_gate_enabled, true);
      assert.ok(Array.isArray(gs.release_gate_steps));
      assert.equal(gs.gate_timeout_hours, 24);
      assert.equal(typeof result.data.created_at, "string");
      assert.equal(typeof result.data.updated_at, "string");
    });
  });

  // ─── updateConfig ────────────────────────────────────────────────────
  describe("updateConfig (PUT /api/v1/orgs/:orgId/autopilot/config)", () => {
    it("updates autopilot config successfully", async () => {
      const result = (await controller.updateConfig(
        "org_acme",
        { gate_strategy: { release_gate_enabled: false, gate_timeout_hours: 48 } },
        mockRequest()
      )) as { data: Record<string, unknown> };
      assert.equal(result.data.version, 2);
    });

    it("throws when gate_strategy is empty", async () => {
      await assert.rejects(
        () => controller.updateConfig("org_acme", { gate_strategy: {} }, mockRequest()),
        BadRequestException
      );
    });

    it("throws when gate_timeout_hours < 1", async () => {
      await assert.rejects(
        () => controller.updateConfig("org_acme", { gate_strategy: { gate_timeout_hours: 0 } }, mockRequest()),
        BadRequestException
      );
    });

    it("throws when gate_timeout_hours > 720", async () => {
      await assert.rejects(
        () => controller.updateConfig("org_acme", { gate_strategy: { gate_timeout_hours: 999 } }, mockRequest()),
        BadRequestException
      );
    });

    it("throws when gate_expiry_hours < 1", async () => {
      await assert.rejects(
        () => controller.updateConfig("org_acme", { gate_strategy: { gate_expiry_hours: 0 } }, mockRequest()),
        BadRequestException
      );
    });

    it("throws when release_gate_steps is empty array", async () => {
      await assert.rejects(
        () => controller.updateConfig("org_acme", { gate_strategy: { release_gate_steps: [] } }, mockRequest()),
        BadRequestException
      );
    });

    it("throws when high_risk_keywords is not an array", async () => {
      await assert.rejects(
        () => controller.updateConfig("org_acme", { gate_strategy: { high_risk_keywords: "auth" as any } }, mockRequest()),
        BadRequestException
      );
    });
  });

  // ─── 权限装饰器验证 ─────────────────────────────────────────────────
  describe("@RequirePermission decorators", () => {
    it("getPendingGates requires autopilot:read", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        AutopilotController.prototype.getPendingGates
      );
      assert.equal(permissions, "autopilot:read");
    });

    it("approveGate requires autopilot:manage", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        AutopilotController.prototype.approveGate
      );
      assert.equal(permissions, "autopilot:manage");
    });

    it("rejectGate requires autopilot:manage", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        AutopilotController.prototype.rejectGate
      );
      assert.equal(permissions, "autopilot:manage");
    });

    it("getConfig requires autopilot:read", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        AutopilotController.prototype.getConfig
      );
      assert.equal(permissions, "autopilot:read");
    });

    it("updateConfig requires autopilot:manage", () => {
      const permissions = Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        AutopilotController.prototype.updateConfig
      );
      assert.equal(permissions, "autopilot:manage");
    });
  });
});

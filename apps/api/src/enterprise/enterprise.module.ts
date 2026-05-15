import { Module } from "@nestjs/common";
import { EnterpriseController } from "./enterprise.controller";
import { SsoService } from "./sso.service";
import { CustomRbacService } from "./custom-rbac.service";
import { AuditExportService } from "./audit-export.service";
import { ComplianceService } from "./compliance.service";
import { LlmConfigService } from "./llm-config.service";

@Module({
  controllers: [EnterpriseController],
  providers: [SsoService, CustomRbacService, AuditExportService, ComplianceService, LlmConfigService],
})
export class EnterpriseModule {}

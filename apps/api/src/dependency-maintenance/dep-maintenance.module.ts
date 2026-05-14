import { Module } from "@nestjs/common";
import { DepMaintenanceController } from "./dep-maintenance.controller";
import { DepScanner } from "./dep-scanner";
import { DepUpgradeService } from "./dep-upgrade.service";

@Module({
  controllers: [DepMaintenanceController],
  providers: [DepScanner, DepUpgradeService],
  exports: [DepScanner, DepUpgradeService],
})
export class DepMaintenanceModule {}

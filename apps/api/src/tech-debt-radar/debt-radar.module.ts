import { Module } from "@nestjs/common";
import { DebtRadarController } from "./debt-radar.controller";
import { DebtScanner } from "./debt-scanner";

@Module({
  controllers: [DebtRadarController],
  providers: [DebtScanner],
  exports: [DebtScanner],
})
export class DebtRadarModule {}

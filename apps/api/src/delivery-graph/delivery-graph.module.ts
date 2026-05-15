import { Module } from "@nestjs/common";
import { DeliveryGraphController } from "./delivery-graph.controller";
import { GraphBuilderService } from "./graph-builder.service";
import { GraphQueryService } from "./graph-query.service";

@Module({
  controllers: [DeliveryGraphController],
  providers: [GraphBuilderService, GraphQueryService],
})
export class DeliveryGraphModule {}

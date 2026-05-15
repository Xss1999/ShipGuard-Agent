import { Global, Module } from "@nestjs/common";
import { PrismaService } from "./prisma/prisma.service";
import { PrismaShipGuardStore } from "./prisma/prisma-shipguard-store";
import { SHIPGUARD_STORE } from "./shipguard-store.port";

@Global()
@Module({
  providers: [
    PrismaService,
    PrismaShipGuardStore,
    { provide: SHIPGUARD_STORE, useExisting: PrismaShipGuardStore },
  ],
  exports: [PrismaService, SHIPGUARD_STORE, PrismaShipGuardStore],
})
export class PersistenceModule {}

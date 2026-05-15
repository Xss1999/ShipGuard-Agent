import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor() {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL is required for PrismaService");
    }
    // 配置连接池参数：单容器限制 5 个连接
    const poolUrl = connectionString.includes("connection_limit")
      ? connectionString
      : (connectionString.includes("?")
          ? `${connectionString}&connection_limit=5&pool_timeout=10`
          : `${connectionString}?connection_limit=5&pool_timeout=10`);
    super({
      adapter: new PrismaPg({ connectionString: poolUrl })
    });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}

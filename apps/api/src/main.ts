import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import bodyParser from "body-parser";
import { AppModule } from "./app.module";
import { StructuredLogger } from "./common/structured-logger";
import { validateEnvironment } from "./common/env-validation";

async function bootstrap(): Promise<void> {
  validateEnvironment(process.env.NODE_ENV ?? "development");

  // CORS 配置（必须在 create 时传入才能正确处理 preflight）
  const corsOrigins = process.env.SHIPGUARD_API_CORS_ORIGINS ?? "";
  const corsOptions = corsOrigins
    ? {
        origin: corsOrigins.split(",").map(s => s.trim()).filter(Boolean),
        credentials: true,
        methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allowedHeaders: ["Content-Type", "Authorization", "X-ShipGuard-Internal-Token", "x-shipguard-user-id", "X-GitHub-Event", "X-GitHub-Delivery", "X-Hub-Signature-256"],
      }
    : { origin: true, credentials: true };

  const app = await NestFactory.create(AppModule, {
    logger: new StructuredLogger(),
    cors: corsOptions,
  });
  app.use(
    bodyParser.json({
      verify: (req, _res, buf) => {
        (req as { rawBody?: Buffer }).rawBody = Buffer.from(buf);
      }
    })
  );

  // 启用优雅关闭（SIGTERM/SIGINT 时执行 shutdown hooks）
  app.enableShutdownHooks();

  const port = Number(process.env.PORT ?? 3001);
  const server = await app.listen(port);

  // 设置请求超时（30 秒），防止慢客户端占用连接
  if (server && typeof server.setTimeout === "function") {
    server.setTimeout(30_000);
  }
}

void bootstrap();


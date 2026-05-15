import { Global, Module } from "@nestjs/common";
import { MetricsStore } from "./metrics-store";
import { PrometheusClient } from "./prometheus-client";
import { SentryClient } from "./sentry-client";
import { ObservabilityService } from "./observability.service";
import { HttpMetricsInterceptor } from "../common/http-metrics.interceptor";

@Global()
@Module({
  providers: [
    MetricsStore,
    {
      provide: PrometheusClient,
      useFactory: () => {
        const url = process.env.PROMETHEUS_URL?.trim();
        return new PrometheusClient(url ?? null);
      },
    },
    {
      provide: SentryClient,
      useFactory: () => {
        const dsn = process.env.SENTRY_DSN?.trim();
        return new SentryClient(dsn ?? null);
      },
    },
    ObservabilityService,
    HttpMetricsInterceptor,
  ],
  exports: [MetricsStore, ObservabilityService, PrometheusClient, SentryClient],
})
export class ObservabilityModule {}

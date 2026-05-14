import { Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { PrismaService } from "../persistence/prisma/prisma.service";

const STALE_QUEUED_MINUTES = 30;
const STALE_RUNNING_MULTIPLIER = 2;

/**
 * 定时扫描 stale analysis job，防止队列堆积和资源泄漏。
 * - queued 超过 30 分钟的 job → 标记为 failed（error_code: stale_queued）
 * - running 超过 maxDuration * 2 的 job → 标记为 failed（error_code: stale_running）
 */
@Injectable()
export class StaleJobSweeper {
  private readonly logger = new Logger(StaleJobSweeper.name);

  constructor(private readonly prisma: PrismaService) {}

  @Cron("* * * * *")
  async sweep(): Promise<void> {
    const now = new Date();

    // 1. 清理 queued 超过 30 分钟的 stale job
    const staleQueuedCutoff = new Date(
      now.getTime() - STALE_QUEUED_MINUTES * 60 * 1000
    );
    const staleQueued = await (this.prisma as any).analysisJob.findMany({
      where: {
        status: "queued",
        createdAt: { lt: staleQueuedCutoff }
      },
      select: { id: true }
    });

    if (staleQueued.length > 0) {
      await (this.prisma as any).analysisJob.updateMany({
        where: {
          id: { in: staleQueued.map((j: { id: string }) => j.id) }
        },
        data: {
          status: "failed",
          errorCode: "stale_queued",
          errorMessage: `任务在队列中排队超过 ${STALE_QUEUED_MINUTES} 分钟，已被定时清理`,
          finishedAt: now
        }
      });
      this.logger.warn(
        `[StaleJobSweeper] 清理了 ${staleQueued.length} 个超过 ${STALE_QUEUED_MINUTES} 分钟的 stale_queued 任务`
      );
    }

    // 2. 清理 running 超过 maxDuration * 2 的 stale job
    //    注：由于 Prisma 不支持 WHERE 列运算，先查询再内存过滤
    const runningJobs = await (this.prisma as any).analysisJob.findMany({
      where: { status: "running", startedAt: { not: null } },
      select: { id: true, maxDuration: true, startedAt: true }
    });

    const staleRunning = runningJobs.filter(
      (j: { id: string; maxDuration: number | null; startedAt: Date }) => {
        const maxDuration = j.maxDuration ?? 900;
        const cutoff = new Date(
          Date.now() - maxDuration * STALE_RUNNING_MULTIPLIER * 1000
        );
        return j.startedAt < cutoff;
      }
    );

    if (staleRunning.length > 0) {
      await (this.prisma as any).analysisJob.updateMany({
        where: {
          id: { in: staleRunning.map((j: { id: string }) => j.id) }
        },
        data: {
          status: "failed",
          errorCode: "stale_running",
          errorMessage: `任务运行时间超过 maxDuration * ${STALE_RUNNING_MULTIPLIER}，已被定时清理`,
          finishedAt: now
        }
      });
      this.logger.warn(
        `[StaleJobSweeper] 清理了 ${staleRunning.length} 个超过 max_duration * ${STALE_RUNNING_MULTIPLIER} 的 stale_running 任务`
      );
    }
  }
}

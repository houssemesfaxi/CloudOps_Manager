import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Metric, Prisma, ServerStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateMetricDto,
  MetricsQueryDto,
  PeriodQueryDto,
} from './dto/monitoring.dto';
import { nextUsage, Usage } from './metric-simulator';

const HOUR = 60 * 60 * 1000;

export type MetricPoint = Pick<
  Metric,
  'cpuUsage' | 'ramUsage' | 'isUp' | 'recordedAt'
>;

export interface MetricsHistory {
  serverId: string;
  from: Date;
  to: Date;
  data: MetricPoint[];
}

export interface Uptime {
  serverId: string;
  from: Date;
  to: Date;
  totalMeasures: number;
  upMeasures: number;
  /** null when there is no measure in the period. */
  uptimePercent: number | null;
}

const pointSelect = {
  cpuUsage: true,
  ramUsage: true,
  isUp: true,
  recordedAt: true,
} satisfies Prisma.MetricSelect;

@Injectable()
export class MonitoringService {
  constructor(private readonly prisma: PrismaService) {}

  /** Manual measure (Admin/DevOps). The scheduler uses simulateAll(). */
  async record(serverId: string, dto: CreateMetricDto): Promise<Metric> {
    await this.checkServer(serverId);
    return this.prisma.metric.create({
      data: { ...dto, serverId, recordedAt: new Date() },
    });
  }

  /** History for the charts, oldest first. Last hour by default. */
  async getMetrics(
    serverId: string,
    query: MetricsQueryDto,
  ): Promise<MetricsHistory> {
    await this.checkServer(serverId);
    const { from, to } = this.period(query, HOUR);

    // The most recent points of the period, then put back in time order.
    const rows = await this.prisma.metric.findMany({
      where: { serverId, recordedAt: { gte: from, lte: to } },
      select: pointSelect,
      orderBy: { recordedAt: 'desc' },
      take: query.limit,
    });
    return { serverId, from, to, data: rows.reverse() };
  }

  async getLatest(serverId: string): Promise<MetricPoint> {
    await this.checkServer(serverId);
    const metric = await this.prisma.metric.findFirst({
      where: { serverId },
      select: pointSelect,
      orderBy: { recordedAt: 'desc' },
    });
    if (!metric) {
      throw new NotFoundException('Aucune mesure pour ce serveur');
    }
    return metric;
  }

  /** Uptime % = measures where the server was up / all measures (RF-MON-4). Last 24 h by default. */
  async getUptime(serverId: string, query: PeriodQueryDto): Promise<Uptime> {
    await this.checkServer(serverId);
    const { from, to } = this.period(query, 24 * HOUR);
    const where = { serverId, recordedAt: { gte: from, lte: to } };

    const [totalMeasures, upMeasures] = await Promise.all([
      this.prisma.metric.count({ where }),
      this.prisma.metric.count({ where: { ...where, isUp: true } }),
    ]);
    const uptimePercent =
      totalMeasures === 0
        ? null
        : Math.round((upMeasures / totalMeasures) * 10000) / 100;
    return { serverId, from, to, totalMeasures, upMeasures, uptimePercent };
  }

  /**
   * True if this process may do the job now. With several API instances, every
   * timer fires but only one instance gets the row, in a single atomic query.
   * 90 % of the interval: with 100 %, a timer that fires a few ms early would
   * be refused and a whole round of measures would be missing.
   */
  async claimRun(name: string, intervalSeconds: number): Promise<boolean> {
    const rows = await this.prisma.$queryRaw<{ name: string }[]>`
      INSERT INTO "scheduler_runs" ("name", "lastRun") VALUES (${name}, now())
      ON CONFLICT ("name") DO UPDATE SET "lastRun" = now()
      WHERE "scheduler_runs"."lastRun"
        < now() - make_interval(secs => ${intervalSeconds * 0.9}::double precision)
      RETURNING "name"`;
    return rows.length > 0;
  }

  /**
   * One simulated measure per monitored server (called by the scheduler).
   * ACTIVE: CPU/RAM random walk, up. OFFLINE: down, 0 %.
   * STOPPED and MAINTENANCE are planned stops: no measure, so they do not
   * lower the uptime.
   * Returns the number of measures written.
   */
  async simulateAll(random: () => number = Math.random): Promise<number> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.writeRound(random);
      } catch (e) {
        // P2003: a server was deleted between the read and the write, which
        // cancels the whole insert. Read the servers again and retry.
        const deleted =
          e instanceof Prisma.PrismaClientKnownRequestError &&
          e.code === 'P2003';
        if (!deleted || attempt === 3) {
          throw e;
        }
      }
    }
  }

  private async writeRound(random: () => number): Promise<number> {
    const servers = await this.prisma.server.findMany({
      where: { status: { in: [ServerStatus.ACTIVE, ServerStatus.OFFLINE] } },
      select: {
        id: true,
        status: true,
        metrics: {
          select: { cpuUsage: true, ramUsage: true },
          orderBy: { recordedAt: 'desc' },
          take: 1,
        },
      },
    });

    // One timestamp for the whole tick, taken from the API's clock: the
    // Prisma default (now()) can be a few ms ahead of it, and a history
    // request made right after the write would then miss the new measure.
    const recordedAt = new Date();
    const data = servers.map((s) => {
      if (s.status === ServerStatus.OFFLINE) {
        return {
          serverId: s.id,
          cpuUsage: 0,
          ramUsage: 0,
          isUp: false,
          recordedAt,
        };
      }
      const previous: Usage | null = s.metrics[0] ?? null;
      return {
        serverId: s.id,
        ...nextUsage(previous, random),
        isUp: true,
        recordedAt,
      };
    });

    if (data.length === 0) {
      return 0;
    }
    const { count } = await this.prisma.metric.createMany({ data });
    return count;
  }

  private period(
    query: PeriodQueryDto,
    defaultLength: number,
  ): { from: Date; to: Date } {
    const to = query.to ?? new Date();
    const from = query.from ?? new Date(to.getTime() - defaultLength);
    if (from > to) {
      throw new BadRequestException('"from" doit être avant "to"');
    }
    return { from, to };
  }

  private async checkServer(serverId: string): Promise<void> {
    const server = await this.prisma.server.findUnique({
      where: { id: serverId },
      select: { id: true },
    });
    if (!server) {
      throw new NotFoundException('Serveur introuvable');
    }
  }
}

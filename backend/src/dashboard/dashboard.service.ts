import { BadRequestException, Injectable } from '@nestjs/common';
import {
  AlertSeverity,
  AlertStatus,
  ApplicationStatus,
  Prisma,
  ProjectStatus,
  ServerStatus,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  DashboardChartsQueryDto,
  DashboardFilterDto,
} from './dto/dashboard.dto';

const HOUR = 60 * 60 * 1000;
/** About this many points on the CPU/RAM chart, whatever the period. */
const CHART_POINTS = 48;

/** { total: 3, byStatus: { ACTIVE: 2, STOPPED: 1, ... } } */
export interface Counter<K extends string> {
  total: number;
  byStatus: Record<K, number>;
}

export interface RecentAlert {
  id: string;
  severity: AlertSeverity;
  status: AlertStatus;
  message: string;
  triggeredValue: number;
  createdAt: Date;
  server: { id: string; name: string };
}

/** GET /dashboard/summary (RF-DSH-1). */
export interface DashboardSummary {
  projects: Counter<ProjectStatus>;
  servers: Counter<ServerStatus>;
  applications: Counter<ApplicationStatus>;
  alerts: Counter<AlertStatus> & {
    /** Alerts not resolved yet (OPEN + ACKNOWLEDGED), by severity. */
    activeBySeverity: Record<AlertSeverity, number>;
  };
  /** The 5 most recent alerts not resolved yet. */
  recentAlerts: RecentAlert[];
}

export interface UsagePoint {
  /** Start of the time slot. */
  time: Date;
  /** Average over every server up during the slot, in %. */
  avgCpu: number;
  avgRam: number;
  measures: number;
}

/** GET /dashboard/charts (RF-DSH-2). */
export interface DashboardCharts {
  from: Date;
  to: Date;
  /** Length of one slot of the usage chart. */
  bucketSeconds: number;
  usage: UsagePoint[];
  /** Alerts raised during the period, by severity. */
  alertsBySeverity: Record<AlertSeverity, number>;
  serversByProvider: { provider: string; count: number }[];
}

interface UsageRow {
  bucket: Date;
  cpu: number;
  ram: number;
  measures: number;
}

/**
 * Read-only aggregations for the dashboard. It reads the tables directly
 * (servers, applications, metrics, alerts) so it does not depend on the other
 * modules' services.
 */
@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getSummary(filter: DashboardFilterDto): Promise<DashboardSummary> {
    const servers = this.serverWhere(filter);
    const onServers = { server: servers };
    const notResolved = { not: AlertStatus.RESOLVED };

    const [projects, serverRows, appRows, alertRows, severityRows, recent] =
      await Promise.all([
        this.prisma.project.groupBy({
          by: ['status'],
          where: this.projectWhere(filter),
          _count: { _all: true },
        }),
        this.prisma.server.groupBy({
          by: ['status'],
          where: servers,
          _count: { _all: true },
        }),
        this.prisma.application.groupBy({
          by: ['status'],
          where: onServers,
          _count: { _all: true },
        }),
        this.prisma.alert.groupBy({
          by: ['status'],
          where: onServers,
          _count: { _all: true },
        }),
        this.prisma.alert.groupBy({
          by: ['severity'],
          where: { ...onServers, status: notResolved },
          _count: { _all: true },
        }),
        this.prisma.alert.findMany({
          where: { ...onServers, status: notResolved },
          orderBy: { createdAt: 'desc' },
          take: 5,
          select: {
            id: true,
            severity: true,
            status: true,
            message: true,
            triggeredValue: true,
            createdAt: true,
            server: { select: { id: true, name: true } },
          },
        }),
      ]);

    return {
      projects: counter(projects, 'status', ProjectStatus),
      servers: counter(serverRows, 'status', ServerStatus),
      applications: counter(appRows, 'status', ApplicationStatus),
      alerts: {
        ...counter(alertRows, 'status', AlertStatus),
        activeBySeverity: counter(severityRows, 'severity', AlertSeverity)
          .byStatus,
      },
      recentAlerts: recent,
    };
  }

  async getCharts(query: DashboardChartsQueryDto): Promise<DashboardCharts> {
    const to = query.to ?? new Date();
    const from = query.from ?? new Date(to.getTime() - 24 * HOUR);
    if (from > to) {
      throw new BadRequestException('"from" doit être avant "to"');
    }
    const bucketSeconds = bucketFor(from, to);
    const servers = this.serverWhere(query);

    const [usageRows, severityRows, providerRows] = await Promise.all([
      this.usage(query, from, to, bucketSeconds),
      this.prisma.alert.groupBy({
        by: ['severity'],
        where: { server: servers, createdAt: { gte: from, lte: to } },
        _count: { _all: true },
      }),
      this.prisma.server.groupBy({
        by: ['provider'],
        where: servers,
        _count: { _all: true },
      }),
    ]);

    return {
      from,
      to,
      bucketSeconds,
      usage: usageRows.map((r) => ({
        time: r.bucket,
        avgCpu: round1(r.cpu),
        avgRam: round1(r.ram),
        measures: r.measures,
      })),
      alertsBySeverity: counter(severityRows, 'severity', AlertSeverity)
        .byStatus,
      serversByProvider: providerRows
        .map((r) => ({ provider: r.provider, count: r._count._all }))
        .sort(
          (a, b) => b.count - a.count || a.provider.localeCompare(b.provider),
        ),
    };
  }

  /**
   * Average CPU/RAM per time slot. Prisma cannot group by a time slot, so this
   * one is plain SQL (still with bound parameters, no string concatenation).
   * Only measures where the server was up: a down server (0 %) would pull the
   * average down.
   */
  private usage(
    filter: DashboardFilterDto,
    from: Date,
    to: Date,
    bucketSeconds: number,
  ): Promise<UsageRow[]> {
    const conditions = [
      Prisma.sql`m."recordedAt" >= ${from}`,
      Prisma.sql`m."recordedAt" <= ${to}`,
      Prisma.sql`m."isUp" = true`,
    ];
    if (filter.environmentId) {
      conditions.push(
        Prisma.sql`s."environmentId" = ${filter.environmentId}::uuid`,
      );
    }
    if (filter.projectId) {
      conditions.push(Prisma.sql`e."projectId" = ${filter.projectId}::uuid`);
    }

    return this.prisma.$queryRaw<UsageRow[]>`
      SELECT to_timestamp(
               floor(extract(epoch FROM m."recordedAt") / ${bucketSeconds}::int)
               * ${bucketSeconds}::int
             ) AS bucket,
             avg(m."cpuUsage")::float8 AS cpu,
             avg(m."ramUsage")::float8 AS ram,
             count(*)::int AS measures
      FROM metrics m
      JOIN servers s ON s.id = m."serverId"
      JOIN environments e ON e.id = s."environmentId"
      WHERE ${Prisma.join(conditions, ' AND ')}
      GROUP BY 1
      ORDER BY 1`;
  }

  private serverWhere(filter: DashboardFilterDto): Prisma.ServerWhereInput {
    return {
      ...(filter.environmentId && { environmentId: filter.environmentId }),
      ...(filter.projectId && { environment: { projectId: filter.projectId } }),
    };
  }

  private projectWhere(filter: DashboardFilterDto): Prisma.ProjectWhereInput {
    return {
      ...(filter.projectId && { id: filter.projectId }),
      ...(filter.environmentId && {
        environments: { some: { id: filter.environmentId } },
      }),
    };
  }
}

/** Slot length (multiple of 1 minute) giving about CHART_POINTS points. */
export function bucketFor(from: Date, to: Date): number {
  const seconds = (to.getTime() - from.getTime()) / 1000;
  return Math.max(60, Math.ceil(seconds / CHART_POINTS / 60) * 60);
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** groupBy rows -> { total, byStatus } with 0 for the missing values. */
function counter<K extends string, F extends string>(
  rows: ({ [key in F]: K } & { _count: { _all: number } })[],
  field: F,
  values: Record<string, K>,
): Counter<K> {
  const byStatus = Object.fromEntries(
    Object.values(values).map((v) => [v, 0]),
  ) as Record<K, number>;
  let total = 0;
  for (const row of rows) {
    byStatus[row[field]] = row._count._all;
    total += row._count._all;
  }
  return { total, byStatus };
}

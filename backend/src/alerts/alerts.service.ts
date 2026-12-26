import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AlertStatus, Prisma, ServerStatus } from '@prisma/client';
import {
  paginate,
  PaginatedResponse,
} from '../common/dto/paginated-response.dto';
import { PrismaService } from '../prisma/prisma.service';
import { alertInclude, AlertWithRelations } from './alert.select';
import { AlertsQueryDto } from './dto/alerts.dto';
import { alertMessage, isBreached, measuredValue } from './rule-check';

/** A measure older than this is not used to open or close an alert. */
export const FRESH_MEASURE_MS = 5 * 60 * 1000;

const IN_PROGRESS = [AlertStatus.OPEN, AlertStatus.ACKNOWLEDGED];

export interface EvaluationResult {
  /** Number of (server, rule) pairs checked. */
  checked: number;
  opened: number;
  resolved: number;
}

@Injectable()
export class AlertsService {
  /**
   * Checks run one after the other in this process. Between two API instances,
   * the unique index "alerts_in_progress_key" prevents duplicate alerts.
   */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly prisma: PrismaService) {}

  /** Incident history with filters (RF-ALR-4). Most recent first by default. */
  async findAll(
    query: AlertsQueryDto,
  ): Promise<PaginatedResponse<AlertWithRelations>> {
    if (query.from && query.to && query.from > query.to) {
      throw new BadRequestException('"from" doit être avant "to"');
    }
    const where: Prisma.AlertWhereInput = {
      status: query.status,
      severity: query.severity,
      serverId: query.serverId,
      ruleId: query.ruleId,
      ...((query.from || query.to) && {
        createdAt: { gte: query.from, lte: query.to },
      }),
      ...((query.projectId || query.environmentId) && {
        server: {
          environmentId: query.environmentId,
          ...(query.projectId && {
            environment: { projectId: query.projectId },
          }),
        },
      }),
      ...(query.search && {
        OR: [
          { message: { contains: query.search, mode: 'insensitive' } },
          {
            server: { name: { contains: query.search, mode: 'insensitive' } },
          },
        ],
      }),
    };

    const [rows, total] = await Promise.all([
      this.prisma.alert.findMany({
        where,
        include: alertInclude,
        orderBy: { [query.sortBy ?? 'createdAt']: query.order },
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.alert.count({ where }),
    ]);
    return paginate(rows, total, query);
  }

  async findOne(id: string): Promise<AlertWithRelations> {
    const alert = await this.prisma.alert.findUnique({
      where: { id },
      include: alertInclude,
    });
    if (!alert) {
      throw new NotFoundException('Alerte introuvable');
    }
    return alert;
  }

  /** OPEN -> ACKNOWLEDGED: someone is on it (docs/02, state diagram). */
  async acknowledge(id: string, userId: string): Promise<AlertWithRelations> {
    const alert = await this.findOne(id);
    if (alert.status !== AlertStatus.OPEN) {
      throw new ConflictException(
        'Seule une alerte ouverte peut être acquittée',
      );
    }
    return this.prisma.alert.update({
      where: { id },
      data: {
        status: AlertStatus.ACKNOWLEDGED,
        acknowledgedById: userId,
        acknowledgedAt: new Date(),
      },
      include: alertInclude,
    });
  }

  /**
   * OPEN or ACKNOWLEDGED -> RESOLVED. If the threshold is still breached,
   * the next check opens a new alert: the incident is not over.
   */
  async resolve(id: string): Promise<AlertWithRelations> {
    const alert = await this.findOne(id);
    if (alert.status === AlertStatus.RESOLVED) {
      throw new ConflictException('Cette alerte est déjà résolue');
    }
    return this.prisma.alert.update({
      where: { id },
      data: { status: AlertStatus.RESOLVED, resolvedAt: new Date() },
      include: alertInclude,
    });
  }

  /**
   * Checks the active rules against the latest measure of each ACTIVE server
   * (RF-ALR-2). Called by the scheduler, or by POST /alerts/evaluate.
   * - threshold breached and no alert in progress for (rule, server): new OPEN alert
   * - back under the threshold: the alert in progress is RESOLVED
   * A measure older than 5 minutes, or taken while the server was down, is
   * not used: it says nothing about the CPU/RAM right now.
   */
  evaluate(serverId?: string, now?: Date): Promise<EvaluationResult> {
    const run = this.queue.then(() =>
      this.runEvaluation(serverId, now ?? new Date()),
    );
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async runEvaluation(
    serverId: string | undefined,
    now: Date,
  ): Promise<EvaluationResult> {
    const result: EvaluationResult = { checked: 0, opened: 0, resolved: 0 };

    const rules = await this.prisma.alertRule.findMany({
      where: {
        isActive: true,
        ...(serverId && { OR: [{ serverId }, { serverId: null }] }),
      },
    });
    if (rules.length === 0) {
      return result;
    }

    const servers = await this.prisma.server.findMany({
      where: { id: serverId, status: ServerStatus.ACTIVE },
      select: {
        id: true,
        metrics: {
          where: {
            recordedAt: { gte: new Date(now.getTime() - FRESH_MEASURE_MS) },
          },
          select: { cpuUsage: true, ramUsage: true, isUp: true },
          orderBy: { recordedAt: 'desc' },
          take: 1,
        },
      },
    });

    const inProgress = await this.prisma.alert.findMany({
      where: {
        status: { in: IN_PROGRESS },
        ruleId: { in: rules.map((r) => r.id) },
        serverId: { in: servers.map((s) => s.id) },
      },
      select: { id: true, ruleId: true, serverId: true },
    });
    const key = (ruleId: string | null, srvId: string) => `${ruleId}:${srvId}`;
    const current = new Map(
      inProgress.map((a) => [key(a.ruleId, a.serverId), a.id]),
    );

    const toOpen: Prisma.AlertCreateManyInput[] = [];
    const toResolve: string[] = [];

    for (const server of servers) {
      const measure = server.metrics[0];
      if (!measure?.isUp) {
        continue;
      }
      for (const rule of rules) {
        if (rule.serverId !== null && rule.serverId !== server.id) {
          continue;
        }
        result.checked++;
        const value = measuredValue(rule, measure);
        const alertId = current.get(key(rule.id, server.id));

        if (isBreached(rule, value) && !alertId) {
          toOpen.push({
            ruleId: rule.id,
            serverId: server.id,
            severity: rule.severity,
            triggeredValue: value,
            message: alertMessage(rule, value),
          });
        } else if (!isBreached(rule, value) && alertId) {
          toResolve.push(alertId);
        }
      }
    }

    if (toOpen.length > 0) {
      result.opened = (
        await this.prisma.alert.createMany({
          data: toOpen,
          skipDuplicates: true, // already opened by another instance
        })
      ).count;
    }
    if (toResolve.length > 0) {
      result.resolved = (
        await this.prisma.alert.updateMany({
          where: { id: { in: toResolve } },
          data: { status: AlertStatus.RESOLVED, resolvedAt: now },
        })
      ).count;
    }
    return result;
  }
}

import { Injectable, NotFoundException } from '@nestjs/common';
import { AlertStatus, Prisma } from '@prisma/client';
import {
  paginate,
  PaginatedResponse,
} from '../common/dto/paginated-response.dto';
import { PrismaService } from '../prisma/prisma.service';
import { alertRuleInclude, AlertRuleWithRelations } from './alert.select';
import {
  AlertRulesQueryDto,
  CreateAlertRuleDto,
  UpdateAlertRuleDto,
} from './dto/alert-rules.dto';

/** Threshold rules (RF-ALR-1). The checking itself is in AlertsService.evaluate(). */
@Injectable()
export class AlertRulesService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(
    query: AlertRulesQueryDto,
  ): Promise<PaginatedResponse<AlertRuleWithRelations>> {
    const where: Prisma.AlertRuleWhereInput = {
      metric: query.metric,
      severity: query.severity,
      isActive: query.isActive,
      // The rules that apply to a server: its own ones and the global ones.
      ...(query.serverId && {
        OR: [{ serverId: query.serverId }, { serverId: null }],
      }),
      ...(query.global !== undefined && {
        serverId: query.global ? null : { not: null },
      }),
    };

    const [rows, total] = await Promise.all([
      this.prisma.alertRule.findMany({
        where,
        include: alertRuleInclude,
        orderBy: { [query.sortBy ?? 'createdAt']: query.order },
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.alertRule.count({ where }),
    ]);
    return paginate(rows, total, query);
  }

  async findOne(id: string): Promise<AlertRuleWithRelations> {
    const rule = await this.prisma.alertRule.findUnique({
      where: { id },
      include: alertRuleInclude,
    });
    if (!rule) {
      throw new NotFoundException('Règle introuvable');
    }
    return rule;
  }

  async create(dto: CreateAlertRuleDto): Promise<AlertRuleWithRelations> {
    if (dto.serverId) {
      const server = await this.prisma.server.findUnique({
        where: { id: dto.serverId },
        select: { id: true },
      });
      if (!server) {
        throw new NotFoundException('Serveur introuvable');
      }
    }
    return this.prisma.alertRule.create({
      data: dto,
      include: alertRuleInclude,
    });
  }

  /** Turning a rule off resolves its alerts still in progress. */
  async update(
    id: string,
    dto: UpdateAlertRuleDto,
  ): Promise<AlertRuleWithRelations> {
    await this.findOne(id);
    if (dto.isActive === false) {
      await this.resolveAlertsOf(id);
    }
    return this.prisma.alertRule.update({
      where: { id },
      data: dto,
      include: alertRuleInclude,
    });
  }

  /**
   * Its alerts stay in the history (ruleId set to null by the database),
   * and the ones still in progress are resolved first.
   */
  async remove(id: string): Promise<void> {
    await this.findOne(id);
    await this.resolveAlertsOf(id);
    await this.prisma.alertRule.delete({ where: { id } });
  }

  private resolveAlertsOf(ruleId: string) {
    return this.prisma.alert.updateMany({
      where: { ruleId, status: { not: AlertStatus.RESOLVED } },
      data: { status: AlertStatus.RESOLVED, resolvedAt: new Date() },
    });
  }
}

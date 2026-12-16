import { NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { AlertRulesService } from './alert-rules.service';
import { AlertRulesQueryDto, CreateAlertRuleDto } from './dto/alert-rules.dto';

describe('AlertRulesService', () => {
  const prisma = {
    alertRule: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    alert: { updateMany: jest.fn() },
    server: { findUnique: jest.fn() },
  };
  const service = new AlertRulesService(prisma as unknown as PrismaService);

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.alertRule.findUnique.mockResolvedValue({ id: 'r-1' });
  });

  it('lists the rules of a server together with the global ones', async () => {
    prisma.alertRule.findMany.mockResolvedValue([]);
    prisma.alertRule.count.mockResolvedValue(0);

    await service.findAll(
      plainToInstance(AlertRulesQueryDto, {
        serverId: 's-1',
        isActive: 'true',
      }),
    );

    expect(prisma.alertRule.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          isActive: true,
          OR: [{ serverId: 's-1' }, { serverId: null }],
        }) as unknown,
      }),
    );
  });

  it('returns 404 when the server of a new rule does not exist', async () => {
    prisma.server.findUnique.mockResolvedValue(null);

    await expect(
      service.create({
        serverId: 's-x',
        metric: 'CPU',
        operator: 'GT',
        threshold: 90,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.alertRule.create).not.toHaveBeenCalled();
  });

  it('creates a global rule without checking a server', async () => {
    await service.create({ metric: 'RAM', operator: 'GT', threshold: 85 });

    expect(prisma.server.findUnique).not.toHaveBeenCalled();
    expect(prisma.alertRule.create).toHaveBeenCalled();
  });

  it('resolves the alerts in progress when a rule is turned off', async () => {
    await service.update('r-1', { isActive: false });

    expect(prisma.alert.updateMany).toHaveBeenCalledWith({
      where: { ruleId: 'r-1', status: { not: 'RESOLVED' } },
      data: { status: 'RESOLVED', resolvedAt: expect.any(Date) as unknown },
    });
  });

  it('does not touch the alerts for another change', async () => {
    await service.update('r-1', { threshold: 80 });

    expect(prisma.alert.updateMany).not.toHaveBeenCalled();
  });

  it('resolves the alerts in progress, then deletes the rule', async () => {
    await service.remove('r-1');

    expect(prisma.alert.updateMany).toHaveBeenCalled();
    expect(prisma.alertRule.delete).toHaveBeenCalledWith({
      where: { id: 'r-1' },
    });
  });

  it('returns 404 for an unknown rule', async () => {
    prisma.alertRule.findUnique.mockResolvedValue(null);

    await expect(service.remove('x')).rejects.toBeInstanceOf(NotFoundException);
  });

  describe('CreateAlertRuleDto', () => {
    it('rejects a threshold above 100 and an unknown operator', async () => {
      const dto = plainToInstance(CreateAlertRuleDto, {
        metric: 'CPU',
        operator: 'EQ',
        threshold: 150,
      });
      const errors = await validate(dto);
      expect(errors.map((e) => e.property).sort()).toEqual([
        'operator',
        'threshold',
      ]);
    });
  });
});

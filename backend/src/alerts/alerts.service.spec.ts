import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { PrismaService } from '../prisma/prisma.service';
import { FRESH_MEASURE_MS, AlertsService } from './alerts.service';
import { AlertsQueryDto } from './dto/alerts.dto';
import { alertMessage, isBreached } from './rule-check';

describe('rule-check', () => {
  const gt90 = { metric: 'CPU', operator: 'GT', threshold: 90 } as const;
  const lt10 = { metric: 'RAM', operator: 'LT', threshold: 10 } as const;

  it('GT breaches strictly above the threshold', () => {
    expect(isBreached(gt90, 90.1)).toBe(true);
    expect(isBreached(gt90, 90)).toBe(false);
  });

  it('LT breaches strictly below the threshold', () => {
    expect(isBreached(lt10, 9.9)).toBe(true);
    expect(isBreached(lt10, 10)).toBe(false);
  });

  it('writes a readable French message', () => {
    expect(alertMessage(gt90, 95.24)).toBe('CPU à 95,2 % (seuil > 90 %)');
    expect(alertMessage(lt10, 4)).toBe('RAM à 4 % (seuil < 10 %)');
  });
});

describe('AlertsService', () => {
  const prisma = {
    alert: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
      createMany: jest.fn(),
      updateMany: jest.fn(),
    },
    alertRule: { findMany: jest.fn() },
    server: { findMany: jest.fn() },
  };
  const service = new AlertsService(prisma as unknown as PrismaService);
  const now = new Date('2026-12-15T12:00:00Z');

  const rule = (id: string, over: object = {}) => ({
    id,
    serverId: null,
    metric: 'CPU',
    operator: 'GT',
    threshold: 90,
    severity: 'CRITICAL',
    isActive: true,
    ...over,
  });
  const server = (id: string, cpuUsage: number | null, isUp = true) => ({
    id,
    metrics: cpuUsage === null ? [] : [{ cpuUsage, ramUsage: 50, isUp }],
  });

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.alert.findMany.mockResolvedValue([]);
    prisma.alert.createMany.mockImplementation(
      ({ data }: { data: unknown[] }) => ({
        count: data.length,
      }),
    );
    prisma.alert.updateMany.mockImplementation(
      ({ where }: { where: { id: { in: string[] } } }) => ({
        count: where.id.in.length,
      }),
    );
  });

  describe('evaluate', () => {
    it('does nothing without an active rule', async () => {
      prisma.alertRule.findMany.mockResolvedValue([]);

      const res = await service.evaluate(undefined, now);

      expect(res).toEqual({ checked: 0, opened: 0, resolved: 0 });
      expect(prisma.server.findMany).not.toHaveBeenCalled();
    });

    it('opens an alert when a threshold is breached', async () => {
      prisma.alertRule.findMany.mockResolvedValue([rule('r-1')]);
      prisma.server.findMany.mockResolvedValue([server('s-1', 95)]);

      const res = await service.evaluate(undefined, now);

      expect(res).toEqual({ checked: 1, opened: 1, resolved: 0 });
      expect(prisma.alert.createMany).toHaveBeenCalledWith({
        data: [
          {
            ruleId: 'r-1',
            serverId: 's-1',
            severity: 'CRITICAL',
            triggeredValue: 95,
            message: 'CPU à 95 % (seuil > 90 %)',
          },
        ],
        skipDuplicates: true,
      });
    });

    it('does not open a second alert while one is in progress', async () => {
      prisma.alertRule.findMany.mockResolvedValue([rule('r-1')]);
      prisma.server.findMany.mockResolvedValue([server('s-1', 95)]);
      prisma.alert.findMany.mockResolvedValue([
        { id: 'a-1', ruleId: 'r-1', serverId: 's-1' },
      ]);

      const res = await service.evaluate(undefined, now);

      expect(res.opened).toBe(0);
      expect(prisma.alert.createMany).not.toHaveBeenCalled();
    });

    it('resolves the alert when the value is back under the threshold', async () => {
      prisma.alertRule.findMany.mockResolvedValue([rule('r-1')]);
      prisma.server.findMany.mockResolvedValue([server('s-1', 40)]);
      prisma.alert.findMany.mockResolvedValue([
        { id: 'a-1', ruleId: 'r-1', serverId: 's-1' },
      ]);

      const res = await service.evaluate(undefined, now);

      expect(res).toEqual({ checked: 1, opened: 0, resolved: 1 });
      expect(prisma.alert.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['a-1'] } },
        data: { status: 'RESOLVED', resolvedAt: now },
      });
    });

    it('applies a server rule only to its server, a global rule to all', async () => {
      prisma.alertRule.findMany.mockResolvedValue([
        rule('global'),
        rule('only-s2', { serverId: 's-2', threshold: 50 }),
      ]);
      prisma.server.findMany.mockResolvedValue([
        server('s-1', 60),
        server('s-2', 60),
      ]);

      const res = await service.evaluate(undefined, now);

      // s-1: global; s-2: global + its own rule (60 > 50).
      expect(res).toEqual({ checked: 3, opened: 1, resolved: 0 });
      expect(prisma.alert.createMany).toHaveBeenCalledWith({
        data: [expect.objectContaining({ ruleId: 'only-s2', serverId: 's-2' })],
        skipDuplicates: true,
      });
    });

    it('ignores servers without a recent measure or that are down', async () => {
      prisma.alertRule.findMany.mockResolvedValue([rule('r-1')]);
      prisma.server.findMany.mockResolvedValue([
        server('no-measure', null),
        server('down', 0, false),
      ]);

      const res = await service.evaluate(undefined, now);

      expect(res.checked).toBe(0);
      expect(prisma.server.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: undefined, status: 'ACTIVE' },
          select: expect.objectContaining({
            metrics: expect.objectContaining({
              where: {
                recordedAt: {
                  gte: new Date(now.getTime() - FRESH_MEASURE_MS),
                },
              },
            }) as unknown,
          }) as unknown,
        }),
      );
    });

    it('runs the checks one after the other', async () => {
      const order: string[] = [];
      prisma.alertRule.findMany.mockImplementation(async () => {
        order.push('start');
        await new Promise((r) => setTimeout(r, 5));
        order.push('end');
        return [];
      });

      await Promise.all([service.evaluate(), service.evaluate()]);

      expect(order).toEqual(['start', 'end', 'start', 'end']);
    });
  });

  describe('acknowledge / resolve', () => {
    it('acknowledges an open alert and records who did it', async () => {
      prisma.alert.findUnique.mockResolvedValue({ id: 'a-1', status: 'OPEN' });

      await service.acknowledge('a-1', 'u-1');

      expect(prisma.alert.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'ACKNOWLEDGED',
            acknowledgedById: 'u-1',
          }) as unknown,
        }),
      );
    });

    it('refuses to acknowledge an alert that is not open (409)', async () => {
      prisma.alert.findUnique.mockResolvedValue({
        id: 'a-1',
        status: 'ACKNOWLEDGED',
      });

      await expect(service.acknowledge('a-1', 'u-1')).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('resolves an acknowledged alert', async () => {
      prisma.alert.findUnique.mockResolvedValue({
        id: 'a-1',
        status: 'ACKNOWLEDGED',
      });

      await service.resolve('a-1');

      expect(prisma.alert.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'RESOLVED' }) as unknown,
        }),
      );
    });

    it('refuses to resolve twice (409) and returns 404 for an unknown alert', async () => {
      prisma.alert.findUnique.mockResolvedValueOnce({
        id: 'a-1',
        status: 'RESOLVED',
      });
      await expect(service.resolve('a-1')).rejects.toBeInstanceOf(
        ConflictException,
      );

      prisma.alert.findUnique.mockResolvedValueOnce(null);
      await expect(service.resolve('x')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('findAll', () => {
    it('filters by status, severity, project and period', async () => {
      prisma.alert.findMany.mockResolvedValue([]);
      prisma.alert.count.mockResolvedValue(0);
      const from = '2026-12-01T00:00:00.000Z';

      await service.findAll(
        plainToInstance(AlertsQueryDto, {
          status: 'OPEN',
          severity: 'CRITICAL',
          projectId: 'p-1',
          from,
        }),
      );

      expect(prisma.alert.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: 'OPEN',
            severity: 'CRITICAL',
            createdAt: { gte: new Date(from), lte: undefined },
            server: {
              environmentId: undefined,
              environment: { projectId: 'p-1' },
            },
          }) as unknown,
          orderBy: { createdAt: 'desc' },
        }),
      );
    });

    it('refuses a period where from is after to', async () => {
      await expect(
        service.findAll(
          plainToInstance(AlertsQueryDto, {
            from: '2026-12-02',
            to: '2026-12-01',
          }),
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});

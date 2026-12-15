import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { bucketFor, DashboardService } from './dashboard.service';
import { DashboardChartsQueryDto } from './dto/dashboard.dto';

describe('bucketFor', () => {
  const at = (minutes: number) => new Date(minutes * 60 * 1000);

  it('uses 30-minute slots for 24 hours (48 points)', () => {
    expect(bucketFor(at(0), at(24 * 60))).toBe(30 * 60);
  });

  it('never goes below 1 minute', () => {
    expect(bucketFor(at(0), at(10))).toBe(60);
  });

  it('rounds up to a whole minute', () => {
    expect(bucketFor(at(0), at(60))).toBe(120); // 75 s -> 2 min
  });
});

describe('DashboardService', () => {
  const prisma = {
    project: { groupBy: jest.fn() },
    server: { groupBy: jest.fn() },
    application: { groupBy: jest.fn() },
    alert: { groupBy: jest.fn(), findMany: jest.fn() },
    $queryRaw: jest.fn(),
  };
  const service = new DashboardService(prisma as unknown as PrismaService);
  const count = (n: number) => ({ _count: { _all: n } });

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.project.groupBy.mockResolvedValue([]);
    prisma.server.groupBy.mockResolvedValue([]);
    prisma.application.groupBy.mockResolvedValue([]);
    prisma.alert.groupBy.mockResolvedValue([]);
    prisma.alert.findMany.mockResolvedValue([]);
    prisma.$queryRaw.mockResolvedValue([]);
  });

  describe('getSummary', () => {
    it('counts by status, with 0 for the missing values', async () => {
      prisma.server.groupBy.mockResolvedValue([
        { status: 'ACTIVE', ...count(3) },
        { status: 'OFFLINE', ...count(1) },
      ]);

      const res = await service.getSummary({});

      expect(res.servers).toEqual({
        total: 4,
        byStatus: { ACTIVE: 3, STOPPED: 0, MAINTENANCE: 0, OFFLINE: 1 },
      });
      expect(res.projects).toEqual({
        total: 0,
        byStatus: { ACTIVE: 0, ARCHIVED: 0 },
      });
    });

    it('gives the active alerts by severity and the recent ones', async () => {
      prisma.alert.groupBy
        .mockResolvedValueOnce([
          { status: 'OPEN', ...count(2) },
          { status: 'RESOLVED', ...count(5) },
        ])
        .mockResolvedValueOnce([{ severity: 'CRITICAL', ...count(2) }]);
      prisma.alert.findMany.mockResolvedValue([{ id: 'a-1' }]);

      const res = await service.getSummary({});

      expect(res.alerts).toEqual({
        total: 7,
        byStatus: { OPEN: 2, ACKNOWLEDGED: 0, RESOLVED: 5 },
        activeBySeverity: { INFO: 0, WARNING: 0, CRITICAL: 2 },
      });
      expect(res.recentAlerts).toEqual([{ id: 'a-1' }]);
      expect(prisma.alert.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { server: {}, status: { not: 'RESOLVED' } },
          orderBy: { createdAt: 'desc' },
          take: 5,
        }),
      );
    });

    it('filters everything by project and environment', async () => {
      await service.getSummary({ projectId: 'p-1', environmentId: 'e-1' });

      const servers = {
        environmentId: 'e-1',
        environment: { projectId: 'p-1' },
      };
      expect(prisma.server.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({ where: servers }),
      );
      expect(prisma.application.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({ where: { server: servers } }),
      );
      expect(prisma.project.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'p-1', environments: { some: { id: 'e-1' } } },
        }),
      );
    });
  });

  describe('getCharts', () => {
    it('covers the last 24 hours by default', async () => {
      const res = await service.getCharts({});

      expect(res.to.getTime() - res.from.getTime()).toBe(24 * 60 * 60 * 1000);
      expect(res.bucketSeconds).toBe(30 * 60);
    });

    it('refuses a period where from is after to', async () => {
      await expect(
        service.getCharts({
          from: new Date('2026-12-02'),
          to: new Date('2026-12-01'),
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rounds the averages and sorts the providers', async () => {
      const time = new Date('2026-12-01T10:00:00Z');
      prisma.$queryRaw.mockResolvedValue([
        { bucket: time, cpu: 42.123, ram: 60.06, measures: 4 },
      ]);
      prisma.server.groupBy.mockResolvedValue([
        { provider: 'OVH', ...count(1) },
        { provider: 'AWS', ...count(3) },
        { provider: 'Azure', ...count(1) },
      ]);
      prisma.alert.groupBy.mockResolvedValue([
        { severity: 'WARNING', ...count(2) },
      ]);

      const res = await service.getCharts({});

      expect(res.usage).toEqual([
        { time, avgCpu: 42.1, avgRam: 60.1, measures: 4 },
      ]);
      expect(res.serversByProvider).toEqual([
        { provider: 'AWS', count: 3 },
        { provider: 'Azure', count: 1 },
        { provider: 'OVH', count: 1 },
      ]);
      expect(res.alertsBySeverity).toEqual({
        INFO: 0,
        WARNING: 2,
        CRITICAL: 0,
      });
    });
  });

  describe('DashboardChartsQueryDto', () => {
    it('accepts the filters and ISO dates', async () => {
      const dto = plainToInstance(DashboardChartsQueryDto, {
        projectId: '2b0c6f1e-8a8e-4a63-9a43-6b1d1f8f5b11',
        from: '2026-12-01T00:00:00Z',
      });
      expect(await validate(dto)).toHaveLength(0);
      expect(dto.from).toBeInstanceOf(Date);
    });

    it('rejects an id that is not a UUID', async () => {
      const dto = plainToInstance(DashboardChartsQueryDto, { projectId: '12' });
      const errors = await validate(dto);
      expect(errors.map((e) => e.property)).toEqual(['projectId']);
    });
  });
});

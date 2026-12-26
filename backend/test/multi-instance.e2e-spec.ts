import { randomUUID } from 'crypto';
import { AlertsService } from './../src/alerts/alerts.service';
import { MonitoringService } from './../src/monitoring/monitoring.service';
import { PrismaService } from './../src/prisma/prisma.service';

/**
 * On AWS two API instances share one database. Each service object below has
 * its own state, like a separate process, and all of them run at the same time.
 * Needs the database running and migrated.
 */
describe('Several API instances on one database (e2e)', () => {
  const prisma = new PrismaService();
  const tag = randomUUID().slice(0, 8);
  const job = `e2e-${tag}`;
  let userId: string;
  let projectId: string;
  let serverId: string;
  let ruleId: string;

  beforeAll(async () => {
    const user = await prisma.user.create({
      data: {
        email: `e2e-multi-${tag}@test.local`,
        passwordHash: 'x',
        firstName: 'E2E',
        lastName: 'Multi',
      },
    });
    userId = user.id;
    const project = await prisma.project.create({
      data: { name: `e2e-multi-${tag}`, createdById: userId },
    });
    projectId = project.id;
    const env = await prisma.environment.create({
      data: { projectId, type: 'PROD', name: 'prod' },
    });
    const server = await prisma.server.create({
      data: {
        environmentId: env.id,
        name: 'web-01',
        provider: 'AWS',
        region: 'us-east-1',
        cpuCores: 2,
        ramGb: 2,
        storageGb: 16,
      },
    });
    serverId = server.id;
    const rule = await prisma.alertRule.create({
      data: { serverId, metric: 'CPU', operator: 'GT', threshold: 80 },
    });
    ruleId = rule.id;
    // In the future: the simulation of the other suites cannot hide it.
    await prisma.metric.create({
      data: {
        serverId,
        cpuUsage: 95,
        ramUsage: 40,
        recordedAt: new Date(Date.now() + 60_000),
      },
    });
  });

  afterAll(async () => {
    await prisma.schedulerRun.deleteMany({ where: { name: job } });
    await prisma.server.deleteMany({ where: { id: serverId } });
    await prisma.project.deleteMany({ where: { id: projectId } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.$disconnect();
  });

  it('only one instance gets each round of measures', async () => {
    const instances = Array.from(
      { length: 6 },
      () => new MonitoringService(prisma),
    );
    const claimAll = async () => {
      const got = await Promise.all(instances.map((i) => i.claimRun(job, 30)));
      return got.filter(Boolean).length;
    };

    expect(await claimAll()).toBe(1); // first run ever
    expect(await claimAll()).toBe(0); // too early

    await prisma.schedulerRun.update({
      where: { name: job },
      data: { lastRun: new Date(Date.now() - 28_500) },
    });
    expect(await claimAll()).toBe(1); // next round, timer slightly early
  });

  it('a server deleted during a round does not cancel the round', async () => {
    const { environmentId } = await prisma.server.findUniqueOrThrow({
      where: { id: serverId },
    });
    const doomed = await prisma.server.create({
      data: {
        environmentId,
        name: 'doomed',
        provider: 'AWS',
        region: 'us-east-1',
        cpuCores: 1,
        ramGb: 1,
        storageGb: 8,
      },
    });
    const before = await prisma.metric.count({ where: { serverId } });

    // Deleted between the read of the servers and the write of the measures.
    const service = new MonitoringService(prisma);
    const createMany = prisma.metric.createMany.bind(prisma.metric);
    const spy = jest
      .spyOn(prisma.metric, 'createMany')
      .mockImplementationOnce((async (args: never) => {
        await prisma.server.delete({ where: { id: doomed.id } });
        return createMany(args);
      }) as never);
    await service.simulateAll();
    spy.mockRestore();

    const after = await prisma.metric.count({ where: { serverId } });
    expect(after).toBe(before + 1);
  });

  it('simultaneous checks open a single alert', async () => {
    const instances = Array.from(
      { length: 6 },
      () => new AlertsService(prisma),
    );

    const results = await Promise.all(
      instances.map((i) => i.evaluate(serverId)),
    );

    const count = (status: 'OPEN') =>
      prisma.alert.count({ where: { ruleId, serverId, status } });
    expect(await count('OPEN')).toBe(1);
    expect(results.reduce((n, r) => n + r.opened, 0)).toBeGreaterThanOrEqual(1);
  });
});

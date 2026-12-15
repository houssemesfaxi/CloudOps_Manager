import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { Role } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { PrismaService } from './../src/prisma/prisma.service';
import { setupApp } from './../src/setup-app';

// No background simulation: the test writes its own measures.
process.env.METRICS_INTERVAL_SECONDS = '0';

/**
 * Needs the database running (docker compose up -d db) and migrated.
 * Creates its own project with 2 servers, and filters on it, so the numbers
 * do not depend on what else is in the database. Cleans up at the end.
 */
describe('Dashboard (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const tag = randomUUID().slice(0, 8);
  const password = 'Password1!';
  let token: string;
  let projectId: string;
  let prodId: string;
  const serverIds: string[] = [];

  // The charts are read on a past period (3 h ago -> 1 h ago): the metrics
  // simulation started by the other e2e suites only writes "now", so it
  // cannot add measures to it. 2 hours -> 3-minute slots; "slot" is the
  // start of one of them, so the 2 measures below fall in the same slot.
  const to = new Date(Date.now() - 60 * 60 * 1000);
  const from = new Date(to.getTime() - 2 * 60 * 60 * 1000);
  const slotMs = 3 * 60 * 1000;
  const slot = Math.floor((from.getTime() + 60 * 60 * 1000) / slotMs) * slotMs;
  const at = (seconds: number) => new Date(slot + seconds * 1000);

  const http = () => request(app.getHttpServer());
  const get = (path: string) =>
    http()
      .get(`/api/v1/dashboard${path}`)
      .set({ Authorization: `Bearer ${token}` });

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    setupApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    // A VIEWER is enough: the dashboard is read only, open to every role.
    const email = `e2e-dash-viewer-${tag}@test.local`;
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: await bcrypt.hash(password, 4),
        firstName: 'E2E',
        lastName: 'Viewer',
        role: Role.VIEWER,
      },
    });
    const res = await http()
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);
    token = (res.body as { accessToken: string }).accessToken;

    const project = await prisma.project.create({
      data: { name: `e2e-dash-${tag}`, createdById: user.id },
    });
    projectId = project.id;
    const dev = await prisma.environment.create({
      data: { projectId, type: 'DEV', name: 'dev' },
    });
    const prod = await prisma.environment.create({
      data: { projectId, type: 'PROD', name: 'prod' },
    });
    prodId = prod.id;

    const base = { region: 'eu-west-3', cpuCores: 2, ramGb: 4, storageGb: 80 };
    const web = await prisma.server.create({
      data: { ...base, environmentId: prod.id, name: 'web', provider: 'AWS' },
    });
    const db = await prisma.server.create({
      data: {
        ...base,
        environmentId: dev.id,
        name: 'db',
        provider: 'OVH',
        status: 'OFFLINE',
      },
    });
    serverIds.push(web.id, db.id);

    await prisma.application.create({
      data: {
        serverId: web.id,
        environmentId: prod.id,
        name: 'api',
        version: '1.0.0',
      },
    });

    await prisma.metric.createMany({
      data: [
        {
          serverId: web.id,
          cpuUsage: 40,
          ramUsage: 50,
          recordedAt: at(10),
        },
        {
          serverId: web.id,
          cpuUsage: 60,
          ramUsage: 70,
          recordedAt: at(20),
        },
        // Down: left out of the averages.
        {
          serverId: db.id,
          cpuUsage: 0,
          ramUsage: 0,
          isUp: false,
          recordedAt: at(20),
        },
      ],
    });

    await prisma.alert.createMany({
      data: [
        {
          serverId: web.id,
          severity: 'CRITICAL',
          triggeredValue: 95,
          message: 'CPU > 90 %',
          createdAt: at(30),
        },
        {
          serverId: db.id,
          severity: 'WARNING',
          triggeredValue: 0,
          message: 'Serveur injoignable',
          status: 'RESOLVED',
          createdAt: at(30),
          resolvedAt: at(90),
        },
      ],
    });
  });

  afterAll(async () => {
    // Deleting the servers deletes their apps, metrics and alerts (cascade).
    await prisma.server.deleteMany({ where: { id: { in: serverIds } } });
    await prisma.project.deleteMany({ where: { id: projectId } });
    await prisma.user.deleteMany({
      where: { email: { endsWith: `-${tag}@test.local` } },
    });
    await app.close();
  });

  it('rejects a request without token (401)', () => {
    return http().get('/api/v1/dashboard/summary').expect(401);
  });

  it('rejects a filter that is not a UUID (400)', () => {
    return get('/summary?projectId=abc').expect(400);
  });

  it('counts the resources of a project', async () => {
    const res = await get(`/summary?projectId=${projectId}`).expect(200);

    expect(res.body).toMatchObject({
      projects: { total: 1, byStatus: { ACTIVE: 1, ARCHIVED: 0 } },
      servers: { total: 2, byStatus: { ACTIVE: 1, OFFLINE: 1 } },
      applications: { total: 1, byStatus: { RUNNING: 1 } },
      alerts: {
        total: 2,
        byStatus: { OPEN: 1, ACKNOWLEDGED: 0, RESOLVED: 1 },
        activeBySeverity: { INFO: 0, WARNING: 0, CRITICAL: 1 },
      },
    });
    const recent = res.body as { recentAlerts: { server: { name: string } }[] };
    expect(recent.recentAlerts).toHaveLength(1);
    expect(recent.recentAlerts[0].server.name).toBe('web');
  });

  it('narrows the counters to one environment', async () => {
    const res = await get(`/summary?environmentId=${prodId}`).expect(200);

    expect(res.body).toMatchObject({
      servers: { total: 1, byStatus: { ACTIVE: 1, OFFLINE: 0 } },
      alerts: { total: 1 },
    });
  });

  it('gives the charts of a period', async () => {
    const period = `from=${from.toISOString()}&to=${to.toISOString()}`;
    const res = await get(`/charts?projectId=${projectId}&${period}`).expect(
      200,
    );
    const body = res.body as {
      bucketSeconds: number;
      usage: { avgCpu: number; avgRam: number; measures: number }[];
      alertsBySeverity: Record<string, number>;
      serversByProvider: { provider: string; count: number }[];
    };

    expect(body.bucketSeconds).toBe(180);
    // One slot: the 2 measures of "web"; the down server is left out.
    expect(body.usage).toEqual([
      {
        time: new Date(slot).toISOString(),
        avgCpu: 50,
        avgRam: 60,
        measures: 2,
      },
    ]);
    expect(body.alertsBySeverity).toEqual({ INFO: 0, WARNING: 1, CRITICAL: 1 });
    expect(body.serversByProvider).toEqual([
      { provider: 'AWS', count: 1 },
      { provider: 'OVH', count: 1 },
    ]);
  });

  it('uses the last 24 hours by default', async () => {
    const res = await get(`/charts?projectId=${projectId}`).expect(200);
    const body = res.body as {
      from: string;
      to: string;
      bucketSeconds: number;
    };

    const hours = (Date.parse(body.to) - Date.parse(body.from)) / 3_600_000;
    expect(hours).toBe(24);
    expect(body.bucketSeconds).toBe(1800);
  });

  it('refuses a period where from is after to (400)', () => {
    return get(
      '/charts?from=2026-12-02T00:00:00Z&to=2026-12-01T00:00:00Z',
    ).expect(400);
  });
});

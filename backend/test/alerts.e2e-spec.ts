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

// No background timers: the test writes the measures and runs the checks itself.
process.env.METRICS_INTERVAL_SECONDS = '0';
process.env.ALERTS_INTERVAL_SECONDS = '0';

interface AlertBody {
  id: string;
  status: string;
  severity: string;
  message: string;
  triggeredValue: number;
  ruleId: string | null;
  acknowledgedBy: { id: string } | null;
}

/**
 * Needs the database running (docker compose up -d db) and migrated.
 * Full life of an alert: rule -> measure above the threshold -> OPEN ->
 * ACKNOWLEDGED -> back to normal -> RESOLVED. Cleans up at the end.
 * Checks are run with ?serverId= so they only touch the test server, and the
 * assertions look at the alerts of the test rule only: a global rule already
 * in the database cannot change the result.
 */
describe('Alerts (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const tag = randomUUID().slice(0, 8);
  const password = 'Password1!';
  const tokens: Partial<Record<Role, string>> = {};
  let projectId: string;
  let serverId: string;
  let ruleId: string;
  let alertId: string;
  const alertIds: string[] = [];

  const http = () => request(app.getHttpServer());
  const auth = (role: Role) => ({ Authorization: `Bearer ${tokens[role]}` });

  // The measures are written in the future, one second apart: the monitoring
  // e2e suite runs simulateAll(), which writes a measure "now" for every
  // ACTIVE server, this one included. Ours must stay the latest one.
  let measures = 0;
  const measure = (cpuUsage: number) =>
    prisma.metric.create({
      data: {
        serverId,
        cpuUsage,
        ramUsage: 40,
        recordedAt: new Date(Date.now() + 60_000 + ++measures * 1000),
      },
    });
  const evaluate = () =>
    http()
      .post(`/api/v1/alerts/evaluate?serverId=${serverId}`)
      .set(auth(Role.DEVOPS))
      .expect(200);
  /** Alerts of the test rule, most recent first. */
  const ruleAlerts = async () => {
    const res = await http()
      .get(`/api/v1/alerts?ruleId=${ruleId}&limit=100`)
      .set(auth(Role.VIEWER))
      .expect(200);
    return (res.body as { data: AlertBody[] }).data;
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    setupApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    const passwordHash = await bcrypt.hash(password, 4);
    for (const role of [Role.ADMIN, Role.DEVOPS, Role.VIEWER]) {
      const email = `e2e-alr-${role.toLowerCase()}-${tag}@test.local`;
      await prisma.user.create({
        data: { email, passwordHash, firstName: 'E2E', lastName: role, role },
      });
      const res = await http()
        .post('/api/v1/auth/login')
        .send({ email, password })
        .expect(200);
      tokens[role] = (res.body as { accessToken: string }).accessToken;
    }

    const admin = await prisma.user.findFirstOrThrow({
      where: { email: `e2e-alr-admin-${tag}@test.local` },
    });
    const project = await prisma.project.create({
      data: { name: `e2e-alr-${tag}`, createdById: admin.id },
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
        region: 'eu-west-3',
        cpuCores: 2,
        ramGb: 4,
        storageGb: 80,
      },
    });
    serverId = server.id;
  });

  afterAll(async () => {
    // Deleting the server deletes its rules, measures and alerts (cascade).
    await prisma.server.deleteMany({ where: { id: serverId } });
    await prisma.project.deleteMany({ where: { id: projectId } });
    await prisma.user.deleteMany({
      where: { email: { endsWith: `-${tag}@test.local` } },
    });
    await app.close();
  });

  describe('rules', () => {
    const rule = () => ({
      serverId,
      metric: 'CPU',
      operator: 'GT',
      threshold: 80,
      severity: 'CRITICAL',
    });

    it('rejects a request without token (401)', () => {
      return http().get('/api/v1/alert-rules').expect(401);
    });

    it('a VIEWER cannot create a rule (403)', () => {
      return http()
        .post('/api/v1/alert-rules')
        .set(auth(Role.VIEWER))
        .send(rule())
        .expect(403);
    });

    it('rejects a threshold above 100 % (400)', () => {
      return http()
        .post('/api/v1/alert-rules')
        .set(auth(Role.DEVOPS))
        .send({ ...rule(), threshold: 150 })
        .expect(400);
    });

    it('returns 404 for an unknown server', () => {
      return http()
        .post('/api/v1/alert-rules')
        .set(auth(Role.DEVOPS))
        .send({ ...rule(), serverId: randomUUID() })
        .expect(404);
    });

    it('a DEVOPS creates a rule for the server (201)', async () => {
      const res = await http()
        .post('/api/v1/alert-rules')
        .set(auth(Role.DEVOPS))
        .send(rule())
        .expect(201);
      const body = res.body as { id: string; isActive: boolean };
      ruleId = body.id;
      expect(body.isActive).toBe(true);
      expect(res.body).toMatchObject({ server: { id: serverId } });
    });

    it('lists the rules that apply to the server', async () => {
      const res = await http()
        .get(`/api/v1/alert-rules?serverId=${serverId}&isActive=true`)
        .set(auth(Role.VIEWER))
        .expect(200);
      const ids = (res.body as { data: { id: string }[] }).data.map(
        (r) => r.id,
      );
      expect(ids).toContain(ruleId);
    });
  });

  describe('life of an alert', () => {
    it('does not open an alert under the threshold', async () => {
      await measure(50);
      const res = await evaluate();
      expect(res.body).toMatchObject({ opened: 0 });
      expect(await ruleAlerts()).toHaveLength(0);
    });

    it('opens one alert when the CPU goes above the threshold', async () => {
      await measure(95);
      await evaluate();
      // Still above: no second alert.
      await evaluate();

      const alerts = await ruleAlerts();
      expect(alerts).toHaveLength(1);
      expect(alerts[0]).toMatchObject({
        status: 'OPEN',
        severity: 'CRITICAL',
        triggeredValue: 95,
        message: 'CPU à 95 % (seuil > 80 %)',
        ruleId,
      });
      alertId = alerts[0].id;
      alertIds.push(alertId);
    });

    it('a VIEWER cannot acknowledge (403), a DEVOPS can', async () => {
      await http()
        .patch(`/api/v1/alerts/${alertId}/acknowledge`)
        .set(auth(Role.VIEWER))
        .expect(403);

      const res = await http()
        .patch(`/api/v1/alerts/${alertId}/acknowledge`)
        .set(auth(Role.DEVOPS))
        .expect(200);
      const body = res.body as AlertBody;
      expect(body.status).toBe('ACKNOWLEDGED');
      expect(body.acknowledgedBy).not.toBeNull();
    });

    it('refuses to acknowledge twice (409)', () => {
      return http()
        .patch(`/api/v1/alerts/${alertId}/acknowledge`)
        .set(auth(Role.DEVOPS))
        .expect(409);
    });

    it('resolves the alert by itself when the CPU is back to normal', async () => {
      await measure(30);
      await evaluate();

      const res = await http()
        .get(`/api/v1/alerts/${alertId}`)
        .set(auth(Role.VIEWER))
        .expect(200);
      expect(res.body).toMatchObject({ status: 'RESOLVED' });
    });

    it('refuses to resolve twice (409)', () => {
      return http()
        .patch(`/api/v1/alerts/${alertId}/resolve`)
        .set(auth(Role.ADMIN))
        .expect(409);
    });

    it('an ADMIN resolves an open alert by hand', async () => {
      await measure(97);
      await evaluate();
      const open = (await ruleAlerts()).filter((a) => a.status === 'OPEN');
      expect(open).toHaveLength(1);
      alertIds.push(open[0].id);

      await http()
        .patch(`/api/v1/alerts/${open[0].id}/resolve`)
        .set(auth(Role.ADMIN))
        .expect(200);
    });

    it('filters the history by status', async () => {
      const res = await http()
        .get(`/api/v1/alerts?ruleId=${ruleId}&status=RESOLVED`)
        .set(auth(Role.VIEWER))
        .expect(200);
      expect(res.body).toMatchObject({ meta: { total: 2 } });
    });
  });

  describe('turning off and deleting a rule', () => {
    it('turning the rule off resolves its alert in progress', async () => {
      await measure(99);
      await evaluate();
      const open = (await ruleAlerts()).filter((a) => a.status === 'OPEN');
      expect(open).toHaveLength(1);
      alertIds.push(open[0].id);

      await http()
        .patch(`/api/v1/alert-rules/${ruleId}`)
        .set(auth(Role.DEVOPS))
        .send({ isActive: false })
        .expect(200);

      const alerts = await ruleAlerts();
      expect(alerts.every((a) => a.status === 'RESOLVED')).toBe(true);
      // An inactive rule is not checked any more: still above, but no new alert.
      await evaluate();
      expect(await ruleAlerts()).toHaveLength(3);
    });

    it('deleting the rule keeps its alerts in the history', async () => {
      await http()
        .delete(`/api/v1/alert-rules/${ruleId}`)
        .set(auth(Role.DEVOPS))
        .expect(204);

      for (const id of alertIds) {
        const res = await http()
          .get(`/api/v1/alerts/${id}`)
          .set(auth(Role.VIEWER))
          .expect(200);
        expect(res.body).toMatchObject({ ruleId: null, rule: null });
      }
    });
  });
});

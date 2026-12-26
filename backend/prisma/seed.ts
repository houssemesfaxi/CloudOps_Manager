/**
 * Demo data for the defense and for local development.
 *
 *   npx prisma db seed                    (or: npm run db:seed)
 *   docker compose exec backend npx prisma db seed
 *
 * Creates 4 accounts, 3 projects, 10 servers, 13 applications, 12 hours of
 * CPU/RAM history, 5 alert rules and the alerts those rules would have raised
 * on that history (replayed with the same logic as AlertsService.evaluate).
 *
 * - Runs only once: if admin@cloudops.local already exists, nothing is written.
 * - All or nothing, and safe if two servers run it at the same time.
 * - SEED_RESET=true first EMPTIES EVERY TABLE (all accounts and data), then seeds.
 * - SEED_PASSWORD sets the password of the 4 accounts (default: Password1!).
 *
 * The file imports nothing from src/: the Docker image has no sources, only
 * node_modules and prisma/, and the seed must also run there.
 */
import {
  AlertOperator,
  AlertSeverity,
  AlertStatus,
  ApplicationStatus,
  EnvironmentType,
  MetricType,
  Prisma,
  PrismaClient,
  ProjectRole,
  ProjectStatus,
  Role,
  ServerStatus,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const PASSWORD = process.env.SEED_PASSWORD || 'Password1!';
const RESET = process.env.SEED_RESET === 'true';
const BCRYPT_ROUNDS = 10; // same as UsersService

const HISTORY_MINUTES = 12 * 60;
const STEP_MINUTES = 2;
const MINUTE = 60_000;

// ---------------------------------------------------------------------------
// Deterministic random numbers: the same seed gives the same curves each time.
// ---------------------------------------------------------------------------
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random = mulberry32(20261216);
const noise = (size: number) => (random() * 2 - 1) * size;
const clamp = (v: number) => Math.min(99, Math.max(1, v));
const round = (v: number) => Math.round(v * 10) / 10;

// ---------------------------------------------------------------------------
// Accounts
// ---------------------------------------------------------------------------
const USERS = [
  {
    key: 'admin',
    email: 'admin@cloudops.local',
    firstName: 'Alice',
    lastName: 'Martin',
    role: Role.ADMIN,
  },
  {
    key: 'devops',
    email: 'devops@cloudops.local',
    firstName: 'Karim',
    lastName: 'Haddad',
    role: Role.DEVOPS,
  },
  {
    key: 'viewer',
    email: 'viewer@cloudops.local',
    firstName: 'Sarah',
    lastName: 'Trabelsi',
    role: Role.VIEWER,
  },
  {
    key: 'former',
    email: 'ancien@cloudops.local',
    firstName: 'Omar',
    lastName: 'Jaziri',
    role: Role.VIEWER,
    isActive: false, // deactivated account: login refused
  },
] as const;
type UserKey = (typeof USERS)[number]['key'];

// ---------------------------------------------------------------------------
// Projects and environments
// ---------------------------------------------------------------------------
const PROJECTS: {
  name: string;
  description: string;
  status: ProjectStatus;
  owner: UserKey;
  members: UserKey[];
  environments: { key: string; type: EnvironmentType; name: string }[];
}[] = [
  {
    name: 'Boutique en ligne',
    description: 'Site e-commerce : vitrine, API commandes et base de données.',
    status: ProjectStatus.ACTIVE,
    owner: 'admin',
    members: ['devops', 'viewer'],
    environments: [
      { key: 'shop-dev', type: EnvironmentType.DEV, name: 'Développement' },
      { key: 'shop-staging', type: EnvironmentType.STAGING, name: 'Recette' },
      { key: 'shop-prod', type: EnvironmentType.PROD, name: 'Production' },
    ],
  },
  {
    name: 'API Paiement',
    description: 'Service de paiement et traitements de règlement nocturnes.',
    status: ProjectStatus.ACTIVE,
    owner: 'devops',
    members: ['admin'],
    environments: [
      { key: 'pay-dev', type: EnvironmentType.DEV, name: 'Développement' },
      { key: 'pay-prod', type: EnvironmentType.PROD, name: 'Production' },
    ],
  },
  {
    name: 'Intranet RH',
    description: 'Ancien intranet des ressources humaines, remplacé en 2026.',
    status: ProjectStatus.ARCHIVED,
    owner: 'admin',
    members: [],
    environments: [
      { key: 'hr-prod', type: EnvironmentType.PROD, name: 'Production' },
    ],
  },
];

// ---------------------------------------------------------------------------
// Servers, their applications and the shape of their CPU/RAM curves.
// An incident forces a metric close to `peak` between `from` and `to`
// (minutes ago), to make the alert rules trigger at known moments.
// ---------------------------------------------------------------------------
interface Curve {
  base: number;
  amp: number; // amplitude of the slow wave
  jitter: number;
}
interface Incident {
  metric: MetricType;
  from: number;
  to: number;
  peak: number;
}
interface ServerSeed {
  env: string;
  name: string;
  provider: string;
  region: string;
  cpuCores: number;
  ramGb: number;
  storageGb: number;
  ipAddress: string;
  status: ServerStatus;
  cpu: Curve;
  ram: Curve;
  incidents?: Incident[];
  /** STOPPED / MAINTENANCE: no measure after this point (minutes ago). */
  measuredUntil?: number;
  /** OFFLINE: "down" measures after this point (minutes ago). */
  downSince?: number;
  apps: { name: string; version: string; status: ApplicationStatus }[];
}

const { CPU, RAM } = MetricType;
const { RUNNING, STOPPED, FAILED } = ApplicationStatus;

const SERVERS: ServerSeed[] = [
  {
    env: 'shop-dev',
    name: 'web-dev-01',
    provider: 'OVH',
    region: 'GRA',
    cpuCores: 2,
    ramGb: 4,
    storageGb: 50,
    ipAddress: '10.10.1.10',
    status: ServerStatus.ACTIVE,
    cpu: { base: 18, amp: 6, jitter: 4 },
    ram: { base: 38, amp: 4, jitter: 2 },
    apps: [{ name: 'boutique-front', version: '2.4.0-rc1', status: RUNNING }],
  },
  {
    env: 'shop-staging',
    name: 'web-staging-01',
    provider: 'Azure',
    region: 'France Central',
    cpuCores: 2,
    ramGb: 8,
    storageGb: 100,
    ipAddress: '10.20.1.10',
    status: ServerStatus.ACTIVE,
    cpu: { base: 28, amp: 8, jitter: 4 },
    ram: { base: 52, amp: 5, jitter: 2 },
    apps: [
      { name: 'boutique-front', version: '2.4.0-rc1', status: RUNNING },
      { name: 'boutique-api', version: '1.8.0', status: RUNNING },
    ],
  },
  {
    env: 'shop-staging',
    name: 'worker-staging-01',
    provider: 'GCP',
    region: 'europe-west1',
    cpuCores: 2,
    ramGb: 4,
    storageGb: 50,
    ipAddress: '10.20.1.20',
    status: ServerStatus.MAINTENANCE,
    cpu: { base: 22, amp: 6, jitter: 4 },
    ram: { base: 60, amp: 6, jitter: 2 },
    incidents: [{ metric: RAM, from: 300, to: 270, peak: 89 }],
    measuredUntil: 180,
    apps: [{ name: 'order-worker', version: '1.2.0', status: STOPPED }],
  },
  {
    env: 'shop-prod',
    name: 'web-prod-01',
    provider: 'AWS',
    region: 'eu-west-3',
    cpuCores: 4,
    ramGb: 16,
    storageGb: 200,
    ipAddress: '10.30.1.10',
    status: ServerStatus.ACTIVE,
    cpu: { base: 42, amp: 12, jitter: 5 },
    ram: { base: 58, amp: 6, jitter: 2 },
    incidents: [
      { metric: CPU, from: 560, to: 548, peak: 96 },
      { metric: CPU, from: 190, to: 182, peak: 93 },
    ],
    apps: [
      { name: 'boutique-front', version: '2.3.2', status: RUNNING },
      { name: 'boutique-api', version: '1.7.4', status: RUNNING },
    ],
  },
  {
    env: 'shop-prod',
    name: 'web-prod-02',
    provider: 'AWS',
    region: 'eu-west-3',
    cpuCores: 4,
    ramGb: 16,
    storageGb: 200,
    ipAddress: '10.30.1.11',
    status: ServerStatus.OFFLINE,
    cpu: { base: 40, amp: 12, jitter: 5 },
    ram: { base: 57, amp: 6, jitter: 2 },
    incidents: [{ metric: CPU, from: 100, to: 78, peak: 97 }],
    downSince: 76,
    apps: [{ name: 'boutique-front', version: '2.3.2', status: FAILED }],
  },
  {
    env: 'shop-prod',
    name: 'db-prod-01',
    provider: 'AWS',
    region: 'eu-west-3',
    cpuCores: 8,
    ramGb: 32,
    storageGb: 500,
    ipAddress: '10.30.2.10',
    status: ServerStatus.ACTIVE,
    cpu: { base: 48, amp: 10, jitter: 3 },
    ram: { base: 70, amp: 4, jitter: 2 },
    incidents: [
      { metric: CPU, from: 370, to: 350, peak: 80 },
      { metric: CPU, from: 28, to: 0, peak: 82 },
    ],
    apps: [
      { name: 'postgresql', version: '16.4', status: RUNNING },
      { name: 'redis', version: '7.2', status: RUNNING },
    ],
  },
  {
    env: 'pay-dev',
    name: 'api-pay-dev',
    provider: 'On-premise',
    region: 'Tunis DC1',
    cpuCores: 2,
    ramGb: 4,
    storageGb: 80,
    ipAddress: '192.168.10.21',
    status: ServerStatus.ACTIVE,
    cpu: { base: 24, amp: 8, jitter: 4 },
    ram: { base: 35, amp: 4, jitter: 2 },
    incidents: [{ metric: CPU, from: 470, to: 456, peak: 70 }],
    apps: [{ name: 'payment-api', version: '3.1.0-dev', status: RUNNING }],
  },
  {
    env: 'pay-prod',
    name: 'api-pay-prod-01',
    provider: 'GCP',
    region: 'europe-west9',
    cpuCores: 4,
    ramGb: 16,
    storageGb: 200,
    ipAddress: '10.40.1.10',
    status: ServerStatus.ACTIVE,
    cpu: { base: 35, amp: 10, jitter: 4 },
    ram: { base: 62, amp: 5, jitter: 2 },
    incidents: [{ metric: RAM, from: 40, to: 0, peak: 88 }],
    apps: [{ name: 'payment-api', version: '3.0.2', status: RUNNING }],
  },
  {
    env: 'pay-prod',
    name: 'batch-pay-prod',
    provider: 'Azure',
    region: 'West Europe',
    cpuCores: 2,
    ramGb: 8,
    storageGb: 100,
    ipAddress: '10.40.1.20',
    status: ServerStatus.STOPPED,
    cpu: { base: 30, amp: 15, jitter: 5 },
    ram: { base: 45, amp: 6, jitter: 2 },
    measuredUntil: 480,
    apps: [{ name: 'settlement-batch', version: '1.0.5', status: STOPPED }],
  },
  {
    env: 'hr-prod',
    name: 'intranet-rh-01',
    provider: 'On-premise',
    region: 'Tunis DC1',
    cpuCores: 2,
    ramGb: 4,
    storageGb: 100,
    ipAddress: '192.168.10.40',
    status: ServerStatus.STOPPED,
    cpu: { base: 12, amp: 4, jitter: 3 },
    ram: { base: 30, amp: 3, jitter: 2 },
    measuredUntil: 600,
    apps: [{ name: 'intranet', version: '0.9.1', status: STOPPED }],
  },
];

// ---------------------------------------------------------------------------
// Alert rules. server: null = global rule (every server).
// ---------------------------------------------------------------------------
const RULES: {
  server: string | null;
  metric: MetricType;
  operator: AlertOperator;
  threshold: number;
  severity: AlertSeverity;
  isActive: boolean;
}[] = [
  {
    server: null,
    metric: CPU,
    operator: AlertOperator.GT,
    threshold: 90,
    severity: AlertSeverity.CRITICAL,
    isActive: true,
  },
  {
    server: null,
    metric: RAM,
    operator: AlertOperator.GT,
    threshold: 85,
    severity: AlertSeverity.WARNING,
    isActive: true,
  },
  {
    server: 'db-prod-01',
    metric: CPU,
    operator: AlertOperator.GT,
    threshold: 75,
    severity: AlertSeverity.WARNING,
    isActive: true,
  },
  {
    server: 'api-pay-dev',
    metric: CPU,
    operator: AlertOperator.GT,
    threshold: 60,
    severity: AlertSeverity.INFO,
    isActive: true,
  },
  {
    // Under-use rule, switched off: shows a disabled rule in the UI.
    server: null,
    metric: CPU,
    operator: AlertOperator.LT,
    threshold: 5,
    severity: AlertSeverity.INFO,
    isActive: false,
  },
];

// ---------------------------------------------------------------------------
// History generation
// ---------------------------------------------------------------------------
type MetricRow = Prisma.MetricCreateManyInput & { recordedAt: Date };

function valueAt(curve: Curve, phase: number, minutesAgo: number): number {
  const wave = Math.sin((2 * Math.PI * minutesAgo) / 240 + phase);
  return curve.base + curve.amp * wave + noise(curve.jitter);
}

/** Inside an incident the value climbs to the peak in 4 minutes and stays. */
function incidentValue(
  incidents: Incident[],
  metric: MetricType,
  minutesAgo: number,
): number | null {
  for (const i of incidents) {
    if (i.metric !== metric || minutesAgo > i.from || minutesAgo < i.to) {
      continue;
    }
    const ramp = Math.min(1, (i.from - minutesAgo) / 4);
    return i.peak - (1 - ramp) * 12 + noise(1.5);
  }
  return null;
}

function history(server: ServerSeed, serverId: string, now: number) {
  const rows: MetricRow[] = [];
  const phase = random() * Math.PI * 2;
  const incidents = server.incidents ?? [];
  const last = server.measuredUntil ?? 0;

  for (let ago = HISTORY_MINUTES; ago >= last; ago -= STEP_MINUTES) {
    const recordedAt = new Date(now - ago * MINUTE);
    if (server.downSince !== undefined && ago <= server.downSince) {
      rows.push({
        serverId,
        cpuUsage: 0,
        ramUsage: 0,
        isUp: false,
        recordedAt,
      });
      continue;
    }
    const cpu =
      incidentValue(incidents, CPU, ago) ?? valueAt(server.cpu, phase, ago);
    const ram =
      incidentValue(incidents, RAM, ago) ?? valueAt(server.ram, phase, ago);
    rows.push({
      serverId,
      cpuUsage: round(clamp(cpu)),
      ramUsage: round(clamp(ram)),
      isUp: true,
      recordedAt,
    });
  }
  return rows;
}

// Same wording as src/alerts/rule-check.ts.
const fr = (n: number) =>
  n.toLocaleString('fr-FR', { maximumFractionDigits: 1 });
const message = (r: (typeof RULES)[number], value: number) =>
  `${r.metric} à ${fr(value)} % (seuil ${r.operator === AlertOperator.GT ? '>' : '<'} ${fr(r.threshold)} %)`;

/**
 * Replays the alert engine on the history: an alert opens on the first
 * measure that breaches the rule and is resolved on the first one back under
 * the threshold. "Down" measures are skipped, as in AlertsService.evaluate.
 */
function replayAlerts(
  rule: (typeof RULES)[number] & { id: string },
  serverId: string,
  rows: MetricRow[],
) {
  const alerts: Prisma.AlertCreateManyInput[] = [];
  let open: Prisma.AlertCreateManyInput | null = null;
  for (const m of rows) {
    if (!m.isUp) continue;
    const value = rule.metric === CPU ? m.cpuUsage : m.ramUsage;
    const breached =
      rule.operator === AlertOperator.GT
        ? value > rule.threshold
        : value < rule.threshold;
    // The scheduler checks every minute, so the alert follows the measure.
    const checkedAt = new Date(m.recordedAt.getTime() + 20_000);
    if (breached && !open) {
      open = {
        ruleId: rule.id,
        serverId,
        severity: rule.severity,
        status: AlertStatus.OPEN,
        triggeredValue: value,
        message: message(rule, value),
        createdAt: checkedAt,
      };
      alerts.push(open);
    } else if (!breached && open) {
      open.status = AlertStatus.RESOLVED;
      open.resolvedAt = checkedAt;
      open = null;
    }
  }
  return alerts;
}

// ---------------------------------------------------------------------------

async function wipe(db: Prisma.TransactionClient) {
  // Children first (foreign keys).
  await db.alert.deleteMany();
  await db.alertRule.deleteMany();
  await db.metric.deleteMany();
  await db.application.deleteMany();
  await db.server.deleteMany();
  await db.environment.deleteMany();
  await db.projectMember.deleteMany();
  await db.project.deleteMany();
  await db.user.deleteMany();
}

async function seed(db: Prisma.TransactionClient) {
  // On AWS two servers start together: the second one waits here, then finds
  // the data already there. The lock is released at the end of the transaction.
  await db.$executeRaw`SELECT pg_advisory_xact_lock(20261216)`;

  if (RESET) {
    console.log('SEED_RESET=true : suppression de toutes les données...');
    await wipe(db);
  } else if (await db.user.findUnique({ where: { email: USERS[0].email } })) {
    console.log(
      `Données de démonstration déjà présentes (${USERS[0].email}). Rien à faire.\n` +
        'Pour tout recréer : SEED_RESET=true npx prisma db seed (vide toutes les tables).',
    );
    return;
  }

  const now = Date.now();
  const passwordHash = await bcrypt.hash(PASSWORD, BCRYPT_ROUNDS);

  // Accounts
  const userIds = {} as Record<UserKey, string>;
  for (const u of USERS) {
    const created = await db.user.create({
      data: {
        email: u.email,
        passwordHash,
        firstName: u.firstName,
        lastName: u.lastName,
        role: u.role,
        isActive: 'isActive' in u ? u.isActive : true,
      },
    });
    userIds[u.key] = created.id;
  }

  // Projects, members, environments
  const envIds: Record<string, string> = {};
  for (const p of PROJECTS) {
    const project = await db.project.create({
      data: {
        name: p.name,
        description: p.description,
        status: p.status,
        createdById: userIds[p.owner],
        members: {
          create: [
            { userId: userIds[p.owner], projectRole: ProjectRole.OWNER },
            ...p.members.map((m) => ({
              userId: userIds[m],
              projectRole: ProjectRole.MEMBER,
            })),
          ],
        },
        environments: {
          create: p.environments.map((e) => ({ type: e.type, name: e.name })),
        },
      },
      include: { environments: true },
    });
    for (const e of p.environments) {
      envIds[e.key] = project.environments.find((x) => x.name === e.name)!.id;
    }
  }

  // Servers, applications, metrics
  const serverIds: Record<string, string> = {};
  const histories: Record<string, MetricRow[]> = {};
  for (const s of SERVERS) {
    const environmentId = envIds[s.env];
    const server = await db.server.create({
      data: {
        environmentId,
        name: s.name,
        provider: s.provider,
        region: s.region,
        cpuCores: s.cpuCores,
        ramGb: s.ramGb,
        storageGb: s.storageGb,
        ipAddress: s.ipAddress,
        status: s.status,
        applications: {
          create: s.apps.map((a) => ({ ...a, environmentId })),
        },
      },
    });
    serverIds[s.name] = server.id;
    histories[s.name] = history(s, server.id, now);
    await db.metric.createMany({ data: histories[s.name] });
  }

  // Rules and the alerts they raised on the history
  const alerts: Prisma.AlertCreateManyInput[] = [];
  for (const r of RULES) {
    const rule = await db.alertRule.create({
      data: {
        serverId: r.server ? serverIds[r.server] : null,
        metric: r.metric,
        operator: r.operator,
        threshold: r.threshold,
        severity: r.severity,
        isActive: r.isActive,
      },
    });
    if (!r.isActive) continue;
    const targets = r.server ? [r.server] : SERVERS.map((s) => s.name);
    for (const name of targets) {
      alerts.push(
        ...replayAlerts(
          { ...r, id: rule.id },
          serverIds[name],
          histories[name],
        ),
      );
    }
  }

  // Someone is already working on a few of them.
  const ack = (a: Prisma.AlertCreateManyInput, afterMinutes: number) => {
    a.acknowledgedById = userIds.devops;
    a.acknowledgedAt = new Date(
      new Date(a.createdAt!).getTime() + afterMinutes * MINUTE,
    );
    if (a.status === AlertStatus.OPEN) a.status = AlertStatus.ACKNOWLEDGED;
  };
  const ramProd = alerts.find(
    (a) =>
      a.serverId === serverIds['api-pay-prod-01'] &&
      a.status === AlertStatus.OPEN,
  );
  if (ramProd) ack(ramProd, 8);
  const webSpike = alerts
    .filter((a) => a.serverId === serverIds['web-prod-01'])
    .at(-1);
  if (webSpike) ack(webSpike, 3);

  await db.alert.createMany({ data: alerts });

  // Summary
  const count = (s: AlertStatus) => alerts.filter((a) => a.status === s).length;
  const metrics = Object.values(histories).reduce((n, h) => n + h.length, 0);
  console.log(
    [
      'Données de démonstration créées :',
      `  ${USERS.length} comptes, ${PROJECTS.length} projets, ${SERVERS.length} serveurs,`,
      `  ${SERVERS.reduce((n, s) => n + s.apps.length, 0)} applications, ${metrics} mesures (12 h),`,
      `  ${RULES.length} règles, ${alerts.length} alertes (${count(AlertStatus.OPEN)} ouvertes, ` +
        `${count(AlertStatus.ACKNOWLEDGED)} prises en charge, ${count(AlertStatus.RESOLVED)} résolues).`,
      '',
      `Comptes (mot de passe : ${process.env.SEED_PASSWORD ? 'SEED_PASSWORD' : PASSWORD}) :`,
      ...USERS.map(
        (u) =>
          `  ${u.role.padEnd(7)} ${u.email}${'isActive' in u ? ' (désactivé)' : ''}`,
      ),
    ].join('\n'),
  );
}

async function main() {
  if (PASSWORD.length < 8) {
    throw new Error('SEED_PASSWORD doit contenir au moins 8 caractères.');
  }

  // One transaction: all the demo data, or none if something fails.
  await prisma.$transaction(seed, { maxWait: 10_000, timeout: 120_000 });
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => void prisma.$disconnect());

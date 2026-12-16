import { Prisma } from '@prisma/client';

const serverRef = {
  select: {
    id: true,
    name: true,
    status: true,
    environment: {
      select: {
        id: true,
        name: true,
        type: true,
        project: { select: { id: true, name: true } },
      },
    },
  },
} satisfies Prisma.ServerDefaultArgs;

/** Sent with every rule: its server (null for a global rule) and its number of alerts. */
export const alertRuleInclude = {
  server: serverRef,
  _count: { select: { alerts: true } },
} satisfies Prisma.AlertRuleInclude;

export type AlertRuleWithRelations = Prisma.AlertRuleGetPayload<{
  include: typeof alertRuleInclude;
}>;

/** Sent with every alert: its server, its rule (null if deleted) and who acknowledged it. */
export const alertInclude = {
  server: serverRef,
  rule: {
    select: {
      id: true,
      metric: true,
      operator: true,
      threshold: true,
      isActive: true,
    },
  },
  acknowledgedBy: {
    select: { id: true, firstName: true, lastName: true, email: true },
  },
} satisfies Prisma.AlertInclude;

export type AlertWithRelations = Prisma.AlertGetPayload<{
  include: typeof alertInclude;
}>;

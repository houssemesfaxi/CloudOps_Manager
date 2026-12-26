-- Lets several API instances share one database (AWS: 2 instances behind a load balancer).

-- CreateTable
CREATE TABLE "scheduler_runs" (
    "name" TEXT NOT NULL,
    "lastRun" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "scheduler_runs_pkey" PRIMARY KEY ("name")
);

-- Close duplicate alerts in progress, if any (the oldest one stays), so the index can be created.
UPDATE "alerts" a
SET "status" = 'RESOLVED', "resolvedAt" = CURRENT_TIMESTAMP
WHERE a."status" IN ('OPEN', 'ACKNOWLEDGED')
  AND EXISTS (
    SELECT 1 FROM "alerts" b
    WHERE b."ruleId" = a."ruleId"
      AND b."serverId" = a."serverId"
      AND b."status" IN ('OPEN', 'ACKNOWLEDGED')
      AND (b."createdAt", b."id") < (a."createdAt", a."id")
  );

-- One alert in progress at most per rule and server. Partial index: not visible in schema.prisma.
CREATE UNIQUE INDEX "alerts_in_progress_key" ON "alerts"("ruleId", "serverId")
WHERE "status" IN ('OPEN', 'ACKNOWLEDGED');

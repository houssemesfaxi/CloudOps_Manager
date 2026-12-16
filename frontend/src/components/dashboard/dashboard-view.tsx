"use client";

import Link from "next/link";
import { useState } from "react";
import { SEVERITIES } from "@/components/alerts/alert-labels";
import { BarList } from "@/components/charts/bar-list";
import { UsageChart, UsageLegend } from "@/components/charts/usage-chart";
import { SERVER_STATUSES } from "@/components/servers/server-labels";
import { StatusBadge } from "@/components/ui/badge";
import { Card, StatCard } from "@/components/ui/card";
import { Select } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { useApi } from "@/hooks/use-api";
import { useEnvironmentOptions, useProjectOptions } from "@/hooks/use-options";
import { formatDateTime } from "@/lib/format";
import type {
  AlertSeverity,
  DashboardCharts,
  DashboardSummary,
  MetricPoint,
  ServerStatus,
} from "@/types/api";

const PERIODS = [
  { value: 6, label: "6 heures" },
  { value: 24, label: "24 heures" },
  { value: 24 * 7, label: "7 jours" },
];
const REFRESH_MS = 30_000;

/** Status colors: reserved for states, always shown with their label. */
const SERVER_STATUS_COLORS: Record<ServerStatus, string> = {
  ACTIVE: "var(--success)",
  STOPPED: "var(--muted-foreground)",
  MAINTENANCE: "var(--warning)",
  OFFLINE: "var(--danger)",
};
const SEVERITY_COLORS: Record<AlertSeverity, string> = {
  INFO: "var(--info)",
  WARNING: "var(--warning)",
  CRITICAL: "var(--danger)",
};

/** "/" : counters (RF-DSH-1), charts (RF-DSH-2), filters (RF-DSH-3). */
export function DashboardView() {
  const [projectId, setProjectId] = useState("");
  const [environmentId, setEnvironmentId] = useState("");
  const [hours, setHours] = useState(24);
  // Start of the period, set when another period is chosen. Undefined = the
  // API default (last 24 h): no "now" is read while the page is prerendered.
  const [from, setFrom] = useState<string | undefined>(undefined);
  const { projects } = useProjectOptions();
  const { environments } = useEnvironmentOptions(projectId || undefined);

  const filters = { projectId, environmentId };
  const summary = useApi<DashboardSummary>("/dashboard/summary", {
    query: filters,
    refreshInterval: REFRESH_MS,
  });
  const charts = useApi<DashboardCharts>("/dashboard/charts", {
    query: { ...filters, from },
    refreshInterval: REFRESH_MS,
  });

  const s = summary.data;
  const c = charts.data;

  return (
    <>
      <PageHeader
        title="Dashboard"
        description="Vue d’ensemble des projets, serveurs, applications et alertes. Mise à jour toutes les 30 secondes."
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Select
          aria-label="Projet"
          className="w-auto"
          value={projectId}
          onChange={(e) => {
            setProjectId(e.target.value);
            setEnvironmentId("");
          }}
        >
          <option value="">Tous les projets</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
        {projectId && (
          <Select
            aria-label="Environnement"
            className="w-auto"
            value={environmentId}
            onChange={(e) => setEnvironmentId(e.target.value)}
          >
            <option value="">Tous les environnements</option>
            {environments.map((env) => (
              <option key={env.id} value={env.id}>
                {env.name}
              </option>
            ))}
          </Select>
        )}
        <Select
          aria-label="Période des graphiques"
          className="ml-auto w-auto"
          value={hours}
          onChange={(e) => {
            const value = Number(e.target.value);
            setHours(value);
            setFrom(value === 24 ? undefined : periodStart(value));
          }}
        >
          {PERIODS.map((p) => (
            <option key={p.value} value={p.value}>
              Graphiques : {p.label}
            </option>
          ))}
        </Select>
      </div>

      {summary.error && !s ? (
        <ErrorState message={summary.error.message} onRetry={summary.reload} />
      ) : !s ? (
        <LoadingState />
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard
              label="Projets"
              value={s.projects.total}
              hint={`${s.projects.byStatus.ACTIVE} actif(s) · ${s.projects.byStatus.ARCHIVED} archivé(s)`}
            />
            <StatCard
              label="Serveurs"
              value={s.servers.total}
              hint={`${s.servers.byStatus.ACTIVE} actif(s) · ${s.servers.byStatus.OFFLINE} hors ligne`}
            />
            <StatCard
              label="Applications"
              value={s.applications.total}
              hint={`${s.applications.byStatus.RUNNING} en cours · ${s.applications.byStatus.FAILED} en échec`}
            />
            <StatCard
              label="Alertes ouvertes"
              value={s.alerts.byStatus.OPEN}
              hint={`${s.alerts.byStatus.ACKNOWLEDGED} acquittée(s) en cours de traitement`}
            />
          </div>

          <div className="mb-4">
            <Card
              title="Usage CPU / RAM moyen"
              description={
                <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <UsageLegend />
                  <span className="text-xs">
                    Moyenne des serveurs en marche
                    {c && ` · une valeur toutes les ${formatBucket(c.bucketSeconds)}`}
                  </span>
                </span>
              }
            >
              {charts.error && !c ? (
                <ErrorState
                  message={charts.error.message}
                  onRetry={charts.reload}
                />
              ) : !c ? (
                <LoadingState />
              ) : c.usage.length === 0 ? (
                <EmptyState
                  title="Aucune mesure sur la période"
                  description="Les mesures arrivent toutes les 30 secondes pour les serveurs actifs."
                />
              ) : (
                <UsageChart
                  points={toPoints(c.usage)}
                  from={new Date(c.from).getTime()}
                  to={new Date(c.to).getTime()}
                />
              )}
            </Card>
          </div>

          <div className="mb-4 grid gap-4 lg:grid-cols-3">
            <Card title="Serveurs par statut">
              {s.servers.total === 0 ? (
                <p className="text-sm text-muted-foreground">Aucun serveur.</p>
              ) : (
                <BarList
                  label="Serveurs par statut"
                  items={SERVER_STATUSES.map((st) => ({
                    label: st.label,
                    value: s.servers.byStatus[st.value],
                    color: SERVER_STATUS_COLORS[st.value],
                  }))}
                />
              )}
            </Card>
            <Card
              title="Alertes par gravité"
              description="Déclenchées sur la période choisie"
            >
              {!c ? (
                <LoadingState />
              ) : (
                <BarList
                  label="Alertes par gravité"
                  items={SEVERITIES.map((sv) => ({
                    label: sv.label,
                    value: c.alertsBySeverity[sv.value],
                    color: SEVERITY_COLORS[sv.value],
                  }))}
                />
              )}
            </Card>
            <Card title="Serveurs par fournisseur">
              {!c ? (
                <LoadingState />
              ) : c.serversByProvider.length === 0 ? (
                <p className="text-sm text-muted-foreground">Aucun serveur.</p>
              ) : (
                <BarList
                  label="Serveurs par fournisseur"
                  items={c.serversByProvider.map((p) => ({
                    label: p.provider,
                    value: p.count,
                  }))}
                />
              )}
            </Card>
          </div>

          <Card
            title="Dernières alertes en cours"
            description={`${s.alerts.activeBySeverity.CRITICAL} critique(s), ${s.alerts.activeBySeverity.WARNING} warning, ${s.alerts.activeBySeverity.INFO} info non résolue(s)`}
            actions={
              <Link
                href="/alerts"
                className="text-sm text-primary hover:underline"
              >
                Toutes les alertes →
              </Link>
            }
          >
            {s.recentAlerts.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Aucune alerte en cours. Tout va bien.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {s.recentAlerts.map((a) => (
                  <li
                    key={a.id}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm"
                  >
                    <StatusBadge status={a.severity} />
                    <span className="font-medium">{a.message}</span>
                    <Link
                      href={`/servers/${a.server.id}`}
                      className="text-primary hover:underline"
                    >
                      {a.server.name}
                    </Link>
                    <span className="ml-auto flex items-center gap-3 text-muted-foreground">
                      <StatusBadge status={a.status} />
                      <span className="tabular-nums">
                        {formatDateTime(a.createdAt)}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </>
  );
}

/** The chart component draws measures: an average is drawn the same way. */
function toPoints(usage: DashboardCharts["usage"]): MetricPoint[] {
  return usage.map((u) => ({
    cpuUsage: u.avgCpu,
    ramUsage: u.avgRam,
    isUp: true,
    recordedAt: u.time,
  }));
}

/** 1800 -> "30 min", 12600 -> "3 h 30" */
function formatBucket(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`;
}

function periodStart(hours: number): string {
  return new Date(Date.now() - hours * 3_600_000).toISOString();
}

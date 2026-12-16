"use client";

import { StatCard } from "@/components/ui/card";
import { useApi } from "@/hooks/use-api";
import { formatDateTime, formatPercent } from "@/lib/format";
import type { MetricPoint, Server, Uptime } from "@/types/api";

/** Same rhythm as the backend scheduler (METRICS_INTERVAL_SECONDS = 30). */
const REFRESH_MS = 30_000;

/**
 * Latest CPU/RAM and uptime over 24 h (step 10 API), refreshed every 30 s.
 * Used on the server page and on /monitoring.
 */
export function LiveUsage({ server }: { server: Server }) {
  const base = `/monitoring/servers/${server.id}`;
  const latest = useApi<MetricPoint>(`${base}/latest`, {
    refreshInterval: REFRESH_MS,
  });
  const uptime = useApi<Uptime>(`${base}/uptime`, {
    refreshInterval: REFRESH_MS,
  });

  // 404 on /latest = no measure yet: not an error to show.
  const metric = latest.error?.status === 404 ? undefined : latest.data;
  const noMeasure = latest.error?.status === 404;
  const planned =
    server.status === "STOPPED" || server.status === "MAINTENANCE";

  return (
    <div className="mb-4">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="CPU"
          value={metric ? formatPercent(metric.cpuUsage) : "—"}
          hint={metric && `Mesuré le ${formatDateTime(metric.recordedAt)}`}
        />
        <StatCard
          label="RAM"
          value={metric ? formatPercent(metric.ramUsage) : "—"}
        />
        <StatCard
          label="État à la dernière mesure"
          value={metric ? (metric.isUp ? "En marche" : "Injoignable") : "—"}
        />
        <StatCard
          label="Disponibilité (24 h)"
          value={formatPercent(uptime.data?.uptimePercent)}
          hint={
            uptime.data &&
            `${uptime.data.upMeasures} / ${uptime.data.totalMeasures} mesures en marche`
          }
        />
      </div>
      {(noMeasure || planned) && (
        <p className="mt-2 text-xs text-muted-foreground">
          {planned
            ? "Serveur arrêté ou en maintenance : arrêt prévu, aucune mesure n’est enregistrée et la disponibilité n’est pas affectée."
            : "Aucune mesure pour l’instant : la première arrive dans les 30 secondes."}
        </p>
      )}
    </div>
  );
}

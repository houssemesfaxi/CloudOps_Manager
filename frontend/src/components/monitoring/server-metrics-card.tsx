"use client";

import { useState } from "react";
import { formatRule } from "@/components/alerts/alert-labels";
import { UsageChart, UsageLegend } from "@/components/charts/usage-chart";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/form";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/ui/table";
import { useApi } from "@/hooks/use-api";
import { formatDateTime, formatPercent } from "@/lib/format";
import type { AlertRule, MetricsHistory, Paginated } from "@/types/api";

/**
 * The API sends at most 2000 points per request: about 16 h of measures
 * every 30 s, so the longest period is 12 h.
 */
const PERIODS = [
  { value: 15, label: "15 min" },
  { value: 60, label: "1 heure" },
  { value: 360, label: "6 heures" },
  { value: 720, label: "12 heures" },
];
const REFRESH_MS = 30_000;
const MAX_TABLE_ROWS = 200;

/** CPU/RAM history of one server (GET /monitoring/servers/:id/metrics), refreshed every 30 s. */
export function ServerMetricsCard({ serverId }: { serverId: string }) {
  const [minutes, setMinutes] = useState(60);
  // Start of the period, set when another period is chosen: the URL stays the
  // same between two refreshes, and new measures are added at the end.
  // Undefined = the API default (last hour): no "now" is read during render.
  const [from, setFrom] = useState<string | undefined>(undefined);
  const [showTable, setShowTable] = useState(false);

  const { data, error, loading, reload } = useApi<MetricsHistory>(
    `/monitoring/servers/${serverId}/metrics`,
    { query: { from, limit: 2000 }, refreshInterval: REFRESH_MS },
  );
  // Thresholds of the active rules that apply to this server (its own + global).
  const rules = useApi<Paginated<AlertRule>>("/alert-rules", {
    query: { serverId, isActive: true, limit: 100 },
  });
  const thresholds = (rules.data?.data ?? []).map((r) => ({
    label: formatRule(r),
    value: r.threshold,
  }));

  function choosePeriod(value: number) {
    setMinutes(value);
    setFrom(value === 60 ? undefined : periodStart(value));
  }

  const points = data?.data ?? [];

  return (
    <Card
      title="Usage CPU / RAM"
      description={
        <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <UsageLegend />
          {thresholds.length > 0 && (
            <span className="flex items-center gap-1.5 text-xs">
              <span
                className="inline-block w-4 border-t-[1.5px] border-dashed border-muted-foreground"
                aria-hidden
              />
              Seuils d’alerte
            </span>
          )}
        </span>
      }
      actions={
        <>
          <Select
            aria-label="Période"
            className="h-8 w-auto"
            value={minutes}
            onChange={(e) => choosePeriod(Number(e.target.value))}
          >
            {PERIODS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </Select>
          <Button
            size="sm"
            variant="secondary"
            aria-pressed={showTable}
            onClick={() => setShowTable((v) => !v)}
          >
            {showTable ? "Graphique" : "Tableau"}
          </Button>
        </>
      }
    >
      {error && !data ? (
        <ErrorState message={error.message} onRetry={reload} />
      ) : loading ? (
        <LoadingState />
      ) : points.length === 0 ? (
        <EmptyState
          title="Aucune mesure sur la période"
          description="Les mesures arrivent toutes les 30 secondes pour un serveur actif ou hors ligne. Un serveur arrêté ou en maintenance n’en a pas."
        />
      ) : showTable ? (
        <MetricsTable points={points} />
      ) : (
        <UsageChart
          points={points}
          from={new Date(data!.from).getTime()}
          // "to" = the time of the request (the API default: now).
          to={new Date(data!.to).getTime()}
          thresholds={thresholds}
        />
      )}
    </Card>
  );
}

/** Same data as the chart, most recent first (accessibility, exact values). */
function MetricsTable({ points }: { points: MetricsHistory["data"] }) {
  const rows = [...points].reverse().slice(0, MAX_TABLE_ROWS);
  return (
    <div className="max-h-80 overflow-y-auto">
      <Table>
        <THead>
          <Tr>
            <Th>Date</Th>
            <Th className="text-right">CPU</Th>
            <Th className="text-right">RAM</Th>
            <Th>État</Th>
          </Tr>
        </THead>
        <TBody>
          {rows.map((p) => (
            <Tr key={p.recordedAt}>
              <Td className="whitespace-nowrap tabular-nums">
                {formatDateTime(p.recordedAt)}
              </Td>
              <Td className="text-right tabular-nums">
                {formatPercent(p.cpuUsage)}
              </Td>
              <Td className="text-right tabular-nums">
                {formatPercent(p.ramUsage)}
              </Td>
              <Td>{p.isUp ? "En marche" : "Injoignable"}</Td>
            </Tr>
          ))}
        </TBody>
      </Table>
      {points.length > MAX_TABLE_ROWS && (
        <p className="mt-2 text-xs text-muted-foreground">
          Les {MAX_TABLE_ROWS} mesures les plus récentes sur {points.length}.
        </p>
      )}
    </div>
  );
}

function periodStart(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

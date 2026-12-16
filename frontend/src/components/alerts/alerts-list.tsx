"use client";

import Link from "next/link";
import { useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { Pagination } from "@/components/ui/pagination";
import {
  EmptyState,
  ErrorState,
  FormError,
  LoadingState,
} from "@/components/ui/states";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/ui/table";
import { useApi } from "@/hooks/use-api";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useProjectOptions } from "@/hooks/use-options";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { canWrite } from "@/lib/permissions";
import type {
  Alert,
  AlertSeverity,
  AlertStatus,
  EvaluationResult,
  Paginated,
} from "@/types/api";
import { ALERT_STATUSES, formatRule, SEVERITIES } from "./alert-labels";

/** Same rhythm as the backend checks (ALERTS_INTERVAL_SECONDS = 60). */
const REFRESH_MS = 30_000;

interface Props {
  /** Only the alerts of this server (server page): fewer filters, no server column. */
  serverId?: string;
  limit?: number;
}

/** Incident history with filters, acknowledge and resolve (RF-ALR-3, RF-ALR-4). */
export function AlertsList({ serverId, limit = 10 }: Props) {
  const { user } = useAuth();
  const writer = canWrite(user?.role);
  const [status, setStatus] = useState<AlertStatus | "">("");
  const [severity, setSeverity] = useState<AlertSeverity | "">("");
  const [projectId, setProjectId] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<string | null>(null);
  const debouncedSearch = useDebouncedValue(search);
  const { projects } = useProjectOptions();

  const { data, error, loading, reload } = useApi<Paginated<Alert>>(
    "/alerts",
    {
      query: {
        page,
        limit,
        status,
        severity,
        serverId,
        projectId: serverId ? undefined : projectId,
        search: debouncedSearch,
      },
      refreshInterval: REFRESH_MS,
    },
  );

  const filter =
    <T,>(setter: (v: T) => void) =>
    (value: T) => {
      setter(value);
      setPage(1);
    };

  async function act(alert: Alert, action: "acknowledge" | "resolve") {
    setActionError(null);
    setBusyId(alert.id);
    try {
      await api.patch(`/alerts/${alert.id}/${action}`);
      reload();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  /** Runs the checks now instead of waiting for the next scheduler round. */
  async function checkNow() {
    setActionError(null);
    setCheckResult(null);
    setChecking(true);
    try {
      const res = await api.post<EvaluationResult>(
        serverId
          ? `/alerts/evaluate?serverId=${serverId}`
          : "/alerts/evaluate",
      );
      setCheckResult(
        `${res.checked} vérification(s) : ${res.opened} alerte(s) ouverte(s), ${res.resolved} résolue(s).`,
      );
      reload();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setChecking(false);
    }
  }

  const filtered = Boolean(status || severity || projectId || search);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        {!serverId && (
          <Input
            type="search"
            placeholder="Message ou serveur…"
            aria-label="Rechercher"
            className="max-w-xs"
            value={search}
            onChange={(e) => filter(setSearch)(e.target.value)}
          />
        )}
        <Select
          aria-label="Statut"
          className="w-auto"
          value={status}
          onChange={(e) => filter(setStatus)(e.target.value as AlertStatus)}
        >
          <option value="">Tous les statuts</option>
          {ALERT_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Gravité"
          className="w-auto"
          value={severity}
          onChange={(e) =>
            filter(setSeverity)(e.target.value as AlertSeverity)
          }
        >
          <option value="">Toutes les gravités</option>
          {SEVERITIES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </Select>
        {!serverId && (
          <Select
            aria-label="Projet"
            className="w-auto"
            value={projectId}
            onChange={(e) => filter(setProjectId)(e.target.value)}
          >
            <option value="">Tous les projets</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        )}
        {writer && (
          <Button
            variant="secondary"
            className="ml-auto"
            loading={checking}
            onClick={checkNow}
          >
            Vérifier maintenant
          </Button>
        )}
      </div>

      {checkResult && (
        <p role="status" className="text-sm text-muted-foreground">
          {checkResult}
        </p>
      )}
      <FormError message={actionError} />

      {error && !data ? (
        <ErrorState message={error.message} onRetry={reload} />
      ) : loading || !data ? (
        <LoadingState />
      ) : data.data.length === 0 ? (
        <EmptyState
          title="Aucune alerte"
          description={
            filtered
              ? "Aucune alerte ne correspond aux filtres."
              : "Une alerte s’ouvre quand une mesure dépasse le seuil d’une règle active (onglet Règles)."
          }
        />
      ) : (
        <>
          <Table>
            <THead>
              <Tr>
                <Th>Gravité</Th>
                <Th>Alerte</Th>
                {!serverId && <Th>Serveur</Th>}
                <Th>Statut</Th>
                <Th>Déclenchée</Th>
                <Th>Traitement</Th>
                {writer && <Th className="text-right">Actions</Th>}
              </Tr>
            </THead>
            <TBody>
              {data.data.map((a) => (
                <Tr key={a.id}>
                  <Td>
                    <StatusBadge status={a.severity} />
                  </Td>
                  <Td>
                    <p className="font-medium">{a.message}</p>
                    <p className="text-xs text-muted-foreground">
                      {a.rule
                        ? `Règle ${formatRule(a.rule)}${a.rule.isActive ? "" : " (désactivée)"}`
                        : "Règle supprimée"}
                    </p>
                  </Td>
                  {!serverId && (
                    <Td className="whitespace-nowrap">
                      <Link
                        href={`/servers/${a.server.id}`}
                        className="text-primary hover:underline"
                      >
                        {a.server.name}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        {a.server.environment.project.name} ·{" "}
                        {a.server.environment.name}
                      </p>
                    </Td>
                  )}
                  <Td>
                    <StatusBadge status={a.status} />
                  </Td>
                  <Td className="whitespace-nowrap tabular-nums">
                    {formatDateTime(a.createdAt)}
                  </Td>
                  <Td className="text-xs text-muted-foreground">
                    <Handling alert={a} />
                  </Td>
                  {writer && (
                    <Td className="whitespace-nowrap text-right">
                      {a.status === "OPEN" && (
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={busyId === a.id}
                          onClick={() => act(a, "acknowledge")}
                        >
                          Acquitter
                        </Button>
                      )}
                      {a.status !== "RESOLVED" && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="ml-1"
                          disabled={busyId === a.id}
                          onClick={() => act(a, "resolve")}
                        >
                          Résoudre
                        </Button>
                      )}
                    </Td>
                  )}
                </Tr>
              ))}
            </TBody>
          </Table>
          <Pagination meta={data.meta} onPageChange={setPage} />
        </>
      )}
    </div>
  );
}

/** "Acquittée par Ada Lovelace le 15/12/2026 13:05", "Résolue le ...". */
function Handling({ alert }: { alert: Alert }) {
  const lines: string[] = [];
  if (alert.acknowledgedAt) {
    const who = alert.acknowledgedBy
      ? `${alert.acknowledgedBy.firstName} ${alert.acknowledgedBy.lastName}`
      : "un compte supprimé";
    lines.push(
      `Acquittée par ${who} le ${formatDateTime(alert.acknowledgedAt)}`,
    );
  }
  if (alert.resolvedAt) {
    lines.push(`Résolue le ${formatDateTime(alert.resolvedAt)}`);
  }
  if (lines.length === 0) return <>—</>;
  return (
    <>
      {lines.map((l) => (
        <p key={l}>{l}</p>
      ))}
    </>
  );
}

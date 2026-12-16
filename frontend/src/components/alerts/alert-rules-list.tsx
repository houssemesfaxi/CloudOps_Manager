"use client";

import Link from "next/link";
import { useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form";
import { ConfirmDialog } from "@/components/ui/modal";
import { Pagination } from "@/components/ui/pagination";
import {
  EmptyState,
  ErrorState,
  FormError,
  LoadingState,
} from "@/components/ui/states";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/ui/table";
import { useApi } from "@/hooks/use-api";
import { api, errorMessage } from "@/lib/api";
import { canWrite } from "@/lib/permissions";
import type { AlertRule, MetricType, Paginated } from "@/types/api";
import { formatRule, METRICS } from "./alert-labels";
import { AlertRuleFormModal } from "./alert-rule-form-modal";

type Scope = "" | "global" | "server";

interface Props {
  /** Rules that apply to this server (its own + global), from a server's page. */
  serverId?: string;
}

/** Threshold rules (RF-ALR-1): list, create, edit, turn off, delete. */
export function AlertRulesList({ serverId }: Props) {
  const { user } = useAuth();
  const writer = canWrite(user?.role);
  const [scope, setScope] = useState<Scope>("");
  const [metric, setMetric] = useState<MetricType | "">("");
  const [active, setActive] = useState<"" | "true" | "false">("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<AlertRule | "new" | null>(null);
  const [deleting, setDeleting] = useState<AlertRule | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const { data, error, loading, reload } = useApi<Paginated<AlertRule>>(
    "/alert-rules",
    {
      query: {
        page,
        limit: 10,
        serverId,
        global: scope === "" ? undefined : scope === "global",
        metric,
        isActive: active,
      },
    },
  );

  const filter =
    <T,>(setter: (v: T) => void) =>
    (value: T) => {
      setter(value);
      setPage(1);
    };

  async function toggle(rule: AlertRule) {
    setActionError(null);
    try {
      await api.patch(`/alert-rules/${rule.id}`, { isActive: !rule.isActive });
      reload();
    } catch (err) {
      setActionError(errorMessage(err));
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    setActionError(null);
    try {
      await api.delete(`/alert-rules/${deleting.id}`);
      setDeleting(null);
      reload();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        {!serverId && (
          <Select
            aria-label="Portée"
            className="w-auto"
            value={scope}
            onChange={(e) => filter(setScope)(e.target.value as Scope)}
          >
            <option value="">Toutes les règles</option>
            <option value="global">Règles globales</option>
            <option value="server">Règles d’un serveur</option>
          </Select>
        )}
        <Select
          aria-label="Mesure"
          className="w-auto"
          value={metric}
          onChange={(e) => filter(setMetric)(e.target.value as MetricType)}
        >
          <option value="">CPU et RAM</option>
          {METRICS.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </Select>
        <Select
          aria-label="État"
          className="w-auto"
          value={active}
          onChange={(e) =>
            filter(setActive)(e.target.value as "" | "true" | "false")
          }
        >
          <option value="">Actives et désactivées</option>
          <option value="true">Actives</option>
          <option value="false">Désactivées</option>
        </Select>
        {writer && (
          <Button className="ml-auto" onClick={() => setEditing("new")}>
            Nouvelle règle
          </Button>
        )}
      </div>

      {!deleting && <FormError message={actionError} />}

      {error ? (
        <ErrorState message={error.message} onRetry={reload} />
      ) : loading || !data ? (
        <LoadingState />
      ) : data.data.length === 0 ? (
        <EmptyState
          title="Aucune règle"
          description="Une règle ouvre une alerte quand une mesure dépasse son seuil, par exemple CPU > 90 %."
        />
      ) : (
        <>
          <Table>
            <THead>
              <Tr>
                <Th>Condition</Th>
                <Th>Serveur</Th>
                <Th>Gravité</Th>
                <Th>État</Th>
                <Th className="text-right">Alertes</Th>
                {writer && <Th className="text-right">Actions</Th>}
              </Tr>
            </THead>
            <TBody>
              {data.data.map((r) => (
                <Tr key={r.id}>
                  <Td className="whitespace-nowrap font-medium tabular-nums">
                    {formatRule(r)}
                  </Td>
                  <Td className="whitespace-nowrap">
                    {r.server ? (
                      <Link
                        href={`/servers/${r.server.id}`}
                        className="text-primary hover:underline"
                      >
                        {r.server.name}
                      </Link>
                    ) : (
                      <Badge>Tous les serveurs</Badge>
                    )}
                  </Td>
                  <Td>
                    <StatusBadge status={r.severity} />
                  </Td>
                  <Td>
                    {r.isActive ? (
                      <Badge tone="success">Active</Badge>
                    ) : (
                      <Badge>Désactivée</Badge>
                    )}
                  </Td>
                  <Td className="text-right tabular-nums">
                    {r._count.alerts}
                  </Td>
                  {writer && (
                    <Td className="whitespace-nowrap text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => toggle(r)}
                      >
                        {r.isActive ? "Désactiver" : "Activer"}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditing(r)}
                      >
                        Modifier
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-danger"
                        onClick={() => {
                          setActionError(null);
                          setDeleting(r);
                        }}
                      >
                        Supprimer
                      </Button>
                    </Td>
                  )}
                </Tr>
              ))}
            </TBody>
          </Table>
          <Pagination meta={data.meta} onPageChange={setPage} />
        </>
      )}

      {editing && (
        <AlertRuleFormModal
          rule={editing === "new" ? undefined : editing}
          serverId={serverId}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        title="Supprimer la règle"
        danger
        confirmLabel="Supprimer"
        loading={busy}
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
        message={
          deleting && (
            <div className="flex flex-col gap-3">
              <p>
                Supprimer la règle <strong>{formatRule(deleting)}</strong> ?
                Ses alertes en cours sont résolues ; ses {deleting._count.alerts}{" "}
                alerte(s) restent dans l’historique.
              </p>
              <FormError message={actionError} />
            </div>
          )
        }
      />
    </div>
  );
}

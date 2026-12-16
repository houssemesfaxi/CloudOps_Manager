"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form";
import { Modal } from "@/components/ui/modal";
import { FormError } from "@/components/ui/states";
import { useServerOptions } from "@/hooks/use-options";
import { api, errorMessage } from "@/lib/api";
import type {
  AlertOperator,
  AlertRule,
  AlertSeverity,
  MetricType,
} from "@/types/api";
import { METRICS, OPERATORS, SEVERITIES } from "./alert-labels";

interface Props {
  /** Rule to edit. Not set = create a new one. */
  rule?: AlertRule;
  /** Server chosen in advance (when adding from a server's page). */
  serverId?: string;
  onClose: () => void;
  onSaved: (rule: AlertRule) => void;
}

/**
 * Create (POST /alert-rules) or edit (PATCH /alert-rules/:id) a threshold rule.
 * The server of a rule cannot change once created (API rule).
 * Render it only while it is open: {open && <AlertRuleFormModal ... />}.
 */
export function AlertRuleFormModal({
  rule,
  serverId: fixedServerId,
  onClose,
  onSaved,
}: Props) {
  const [serverId, setServerId] = useState(
    rule ? (rule.serverId ?? "") : (fixedServerId ?? ""),
  );
  const [metric, setMetric] = useState<MetricType>(rule?.metric ?? "CPU");
  const [operator, setOperator] = useState<AlertOperator>(
    rule?.operator ?? "GT",
  );
  const [threshold, setThreshold] = useState(String(rule?.threshold ?? 90));
  const [severity, setSeverity] = useState<AlertSeverity>(
    rule?.severity ?? "WARNING",
  );
  const [isActive, setIsActive] = useState(rule?.isActive ?? true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const { servers, loading } = useServerOptions();

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const fields = {
      metric,
      operator,
      threshold: Number(threshold),
      severity,
      isActive,
    };
    try {
      const saved = rule
        ? await api.patch<AlertRule>(`/alert-rules/${rule.id}`, fields)
        : await api.post<AlertRule>("/alert-rules", {
            ...fields,
            serverId: serverId || undefined,
          });
      onSaved(saved);
    } catch (err) {
      setError(errorMessage(err));
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={rule ? "Modifier la règle" : "Nouvelle règle d’alerte"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Annuler
          </Button>
          <Button type="submit" form="rule-form" loading={submitting}>
            {rule ? "Enregistrer" : "Créer"}
          </Button>
        </>
      }
    >
      <form id="rule-form" onSubmit={onSubmit} className="flex flex-col gap-4">
        <FormError message={error} />
        <Field
          label="Serveur surveillé"
          htmlFor="rule-server"
          hint={
            rule
              ? "Ne change pas après la création."
              : "Sans serveur, la règle s’applique à tous les serveurs."
          }
        >
          <Select
            id="rule-server"
            value={serverId}
            disabled={Boolean(rule) || Boolean(fixedServerId) || loading}
            onChange={(e) => setServerId(e.target.value)}
          >
            <option value="">Tous les serveurs (règle globale)</option>
            {rule?.server && !servers.some((s) => s.id === rule.serverId) && (
              <option value={rule.server.id}>{rule.server.name}</option>
            )}
            {servers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {s.environment.project.name} / {s.environment.name}
              </option>
            ))}
          </Select>
        </Field>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Mesure" htmlFor="rule-metric" required>
            <Select
              id="rule-metric"
              value={metric}
              onChange={(e) => setMetric(e.target.value as MetricType)}
            >
              {METRICS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Condition" htmlFor="rule-operator" required>
            <Select
              id="rule-operator"
              value={operator}
              onChange={(e) => setOperator(e.target.value as AlertOperator)}
            >
              {OPERATORS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.sign} {o.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Seuil (%)" htmlFor="rule-threshold" required>
            <Input
              id="rule-threshold"
              type="number"
              required
              min={0}
              max={100}
              step={0.5}
              value={threshold}
              onChange={(e) => setThreshold(e.target.value)}
            />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Gravité" htmlFor="rule-severity">
            <Select
              id="rule-severity"
              value={severity}
              onChange={(e) => setSeverity(e.target.value as AlertSeverity)}
            >
              {SEVERITIES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>
          </Field>
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
            />
            Règle active
          </label>
        </div>
        {rule && rule.isActive && !isActive && (
          <p className="text-xs text-muted-foreground">
            Désactiver la règle résout ses alertes en cours.
          </p>
        )}
      </form>
    </Modal>
  );
}

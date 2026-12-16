import { formatPercent } from "@/lib/format";
import type {
  AlertOperator,
  AlertRule,
  AlertSeverity,
  AlertStatus,
  MetricType,
} from "@/types/api";

export const METRICS: { value: MetricType; label: string }[] = [
  { value: "CPU", label: "CPU" },
  { value: "RAM", label: "RAM" },
];

export const OPERATORS: { value: AlertOperator; label: string; sign: string }[] =
  [
    { value: "GT", label: "supérieur à", sign: ">" },
    { value: "LT", label: "inférieur à", sign: "<" },
  ];

export const SEVERITIES: { value: AlertSeverity; label: string }[] = [
  { value: "INFO", label: "Info" },
  { value: "WARNING", label: "Warning" },
  { value: "CRITICAL", label: "Critique" },
];

export const ALERT_STATUSES: { value: AlertStatus; label: string }[] = [
  { value: "OPEN", label: "Ouvertes" },
  { value: "ACKNOWLEDGED", label: "Acquittées" },
  { value: "RESOLVED", label: "Résolues" },
];

/** "CPU > 90 %" */
export function formatRule(
  rule: Pick<AlertRule, "metric" | "operator" | "threshold">,
): string {
  const sign = OPERATORS.find((o) => o.value === rule.operator)?.sign ?? "?";
  return `${rule.metric} ${sign} ${formatPercent(rule.threshold)}`;
}

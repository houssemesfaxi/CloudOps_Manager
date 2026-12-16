import { AlertOperator, AlertRule, MetricType } from '@prisma/client';

type RuleCheck = Pick<AlertRule, 'metric' | 'operator' | 'threshold'>;
type Usage = { cpuUsage: number; ramUsage: number };

/** The value of the measure that the rule watches. */
export function measuredValue(rule: Pick<RuleCheck, 'metric'>, usage: Usage) {
  return rule.metric === MetricType.CPU ? usage.cpuUsage : usage.ramUsage;
}

/** GT 90: 90.1 breaches, 90 does not. LT 10: 9.9 breaches, 10 does not. */
export function isBreached(rule: RuleCheck, value: number): boolean {
  return rule.operator === AlertOperator.GT
    ? value > rule.threshold
    : value < rule.threshold;
}

const fr = (n: number) =>
  n.toLocaleString('fr-FR', { maximumFractionDigits: 1 });

/** "CPU à 95,2 % (seuil > 90 %)" */
export function alertMessage(rule: RuleCheck, value: number): string {
  const sign = rule.operator === AlertOperator.GT ? '>' : '<';
  return `${rule.metric} à ${fr(value)} % (seuil ${sign} ${fr(rule.threshold)} %)`;
}

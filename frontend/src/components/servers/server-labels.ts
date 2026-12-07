import type { ApplicationStatus, ServerStatus } from "@/types/api";

/** Suggestions for the "Fournisseur" field (any value is accepted). */
export const PROVIDERS = [
  "AWS",
  "Azure",
  "GCP",
  "OVH",
  "Huawei Cloud",
  "On-premise",
];

export const SERVER_STATUSES: { value: ServerStatus; label: string }[] = [
  { value: "ACTIVE", label: "Actif" },
  { value: "STOPPED", label: "Arrêté" },
  { value: "MAINTENANCE", label: "Maintenance" },
  { value: "OFFLINE", label: "Hors ligne" },
];

export const APPLICATION_STATUSES: {
  value: ApplicationStatus;
  label: string;
}[] = [
  { value: "RUNNING", label: "En cours" },
  { value: "STOPPED", label: "Arrêtée" },
  { value: "FAILED", label: "En échec" },
];

/** "2 vCPU · 4 Go · 80 Go" */
export function formatResources(s: {
  cpuCores: number;
  ramGb: number;
  storageGb: number;
}): string {
  return `${s.cpuCores} vCPU · ${s.ramGb} Go RAM · ${s.storageGb} Go`;
}

"use client";

import { useState } from "react";
import { PageHeader } from "@/components/ui/page-header";
import { cn } from "@/lib/cn";
import { AlertRulesList } from "./alert-rules-list";
import { AlertsList } from "./alerts-list";

const TABS = [
  { id: "alerts", label: "Incidents" },
  { id: "rules", label: "Règles" },
] as const;
type Tab = (typeof TABS)[number]["id"];

/** /alerts: incident history and threshold rules, in two tabs. */
export function AlertsView() {
  const [tab, setTab] = useState<Tab>("alerts");

  return (
    <>
      <PageHeader
        title="Alertes"
        description="Une règle ouvre une alerte quand une mesure dépasse son seuil ; la vérification tourne toutes les minutes. L’alerte se résout seule quand la mesure revient à la normale."
      />
      <div
        role="tablist"
        aria-label="Alertes"
        className="mb-4 flex gap-1 border-b border-border"
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            onClick={() => setTab(t.id)}
            className={cn(
              "-mb-px border-b-2 px-4 py-2 text-sm font-medium transition",
              tab === t.id
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "alerts" ? <AlertsList /> : <AlertRulesList />}
      </div>
    </>
  );
}

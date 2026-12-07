"use client";

import { useState, type FormEvent } from "react";
import { APPLICATION_STATUSES } from "@/components/servers/server-labels";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form";
import { Modal } from "@/components/ui/modal";
import { FormError } from "@/components/ui/states";
import { useServerOptions } from "@/hooks/use-options";
import { api, errorMessage } from "@/lib/api";
import type { Application, ApplicationStatus } from "@/types/api";

interface Props {
  /** Application to edit. Not set = create a new one. */
  application?: Application;
  /** Server chosen in advance (when adding from a server's page). */
  serverId?: string;
  onClose: () => void;
  onSaved: (application: Application) => void;
}

/**
 * Create (POST /applications) or edit (PATCH /applications/:id).
 * No environment field: the API gives the application its server's environment.
 * Render it only while it is open: {open && <ApplicationFormModal ... />}.
 */
export function ApplicationFormModal({
  application,
  serverId: fixedServerId,
  onClose,
  onSaved,
}: Props) {
  const [serverId, setServerId] = useState(
    application?.serverId ?? fixedServerId ?? "",
  );
  const [name, setName] = useState(application?.name ?? "");
  const [version, setVersion] = useState(application?.version ?? "");
  const [status, setStatus] = useState<ApplicationStatus>(
    application?.status ?? "RUNNING",
  );
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const { servers, loading } = useServerOptions();

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const body = { serverId, name, version, status };
    try {
      const saved = application
        ? await api.patch<Application>(`/applications/${application.id}`, body)
        : await api.post<Application>("/applications", body);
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
      title={application ? "Modifier l’application" : "Nouvelle application"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Annuler
          </Button>
          <Button type="submit" form="app-form" loading={submitting}>
            {application ? "Enregistrer" : "Créer"}
          </Button>
        </>
      }
    >
      <form id="app-form" onSubmit={onSubmit} className="flex flex-col gap-4">
        <FormError message={error} />
        <Field
          label="Serveur"
          htmlFor="app-server"
          hint="L’application prend l’environnement de ce serveur."
          required
        >
          <Select
            id="app-server"
            required
            value={serverId}
            disabled={loading || Boolean(fixedServerId)}
            onChange={(e) => setServerId(e.target.value)}
          >
            <option value="">
              {loading ? "Chargement…" : "Choisir un serveur"}
            </option>
            {servers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {s.environment.project.name} / {s.environment.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label="Nom"
          htmlFor="app-name"
          hint="Unique sur un serveur, ex. api-paiement"
          required
        >
          <Input
            id="app-name"
            required
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Version" htmlFor="app-version" required>
            <Input
              id="app-version"
              required
              maxLength={50}
              placeholder="1.0.0"
              value={version}
              onChange={(e) => setVersion(e.target.value)}
            />
          </Field>
          <Field label="Statut" htmlFor="app-status">
            <Select
              id="app-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as ApplicationStatus)}
            >
              {APPLICATION_STATUSES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </form>
    </Modal>
  );
}

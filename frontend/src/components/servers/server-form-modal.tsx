"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form";
import { Modal } from "@/components/ui/modal";
import { FormError } from "@/components/ui/states";
import { useEnvironmentOptions, useProjectOptions } from "@/hooks/use-options";
import { api, errorMessage } from "@/lib/api";
import type { Server, ServerStatus } from "@/types/api";
import { PROVIDERS, SERVER_STATUSES } from "./server-labels";

interface Props {
  /** Server to edit. Not set = create a new one. */
  server?: Server;
  onClose: () => void;
  onSaved: (server: Server) => void;
}

/**
 * Create (POST /servers) or edit (PATCH /servers/:id) a server.
 * The status is only chosen at creation: afterwards it has its own route.
 * Render it only while it is open: {open && <ServerFormModal ... />}.
 */
export function ServerFormModal({ server, onClose, onSaved }: Props) {
  const [projectId, setProjectId] = useState(
    server?.environment.project.id ?? "",
  );
  const [form, setForm] = useState({
    environmentId: server?.environmentId ?? "",
    name: server?.name ?? "",
    provider: server?.provider ?? "",
    region: server?.region ?? "",
    cpuCores: String(server?.cpuCores ?? 2),
    ramGb: String(server?.ramGb ?? 4),
    storageGb: String(server?.storageGb ?? 50),
    ipAddress: server?.ipAddress ?? "",
    status: "ACTIVE" as ServerStatus,
  });
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const { projects, loading: projectsLoading } = useProjectOptions();
  const { environments, loading: envLoading } = useEnvironmentOptions(
    projectId || undefined,
  );

  const set = (key: keyof typeof form) => (value: string) =>
    setForm((f) => ({ ...f, [key]: value }));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const body = {
      environmentId: form.environmentId,
      name: form.name,
      provider: form.provider,
      region: form.region,
      cpuCores: Number(form.cpuCores),
      ramGb: Number(form.ramGb),
      storageGb: Number(form.storageGb),
      // Empty field = no IP (null also clears it when editing).
      ipAddress: form.ipAddress.trim() || null,
    };
    try {
      const saved = server
        ? await api.patch<Server>(`/servers/${server.id}`, body)
        : await api.post<Server>("/servers", { ...body, status: form.status });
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
      title={server ? "Modifier le serveur" : "Nouveau serveur"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Annuler
          </Button>
          <Button type="submit" form="server-form" loading={submitting}>
            {server ? "Enregistrer" : "Créer"}
          </Button>
        </>
      }
    >
      <form
        id="server-form"
        onSubmit={onSubmit}
        className="flex flex-col gap-4"
      >
        <FormError message={error} />

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Projet" htmlFor="srv-project" required>
            <Select
              id="srv-project"
              required
              value={projectId}
              disabled={projectsLoading}
              onChange={(e) => {
                setProjectId(e.target.value);
                set("environmentId")("");
              }}
            >
              <option value="">
                {projectsLoading ? "Chargement…" : "Choisir un projet"}
              </option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Environnement"
            htmlFor="srv-env"
            required
            hint={
              projectId && !envLoading && environments.length === 0
                ? "Ce projet n’a pas d’environnement : créez-en un dans la page du projet."
                : undefined
            }
          >
            <Select
              id="srv-env"
              required
              value={form.environmentId}
              disabled={!projectId || envLoading}
              onChange={(e) => set("environmentId")(e.target.value)}
            >
              <option value="">
                {envLoading ? "Chargement…" : "Choisir un environnement"}
              </option>
              {environments.map((env) => (
                <option key={env.id} value={env.id}>
                  {env.name} ({env.type})
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <Field
          label="Nom"
          htmlFor="srv-name"
          hint="Unique dans l’environnement, ex. web-prod-01"
          required
        >
          <Input
            id="srv-name"
            required
            maxLength={100}
            value={form.name}
            onChange={(e) => set("name")(e.target.value)}
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Fournisseur" htmlFor="srv-provider" required>
            <Input
              id="srv-provider"
              required
              maxLength={50}
              list="srv-providers"
              placeholder="AWS, Azure, GCP…"
              value={form.provider}
              onChange={(e) => set("provider")(e.target.value)}
            />
            <datalist id="srv-providers">
              {PROVIDERS.map((p) => (
                <option key={p} value={p} />
              ))}
            </datalist>
          </Field>
          <Field label="Région" htmlFor="srv-region" required>
            <Input
              id="srv-region"
              required
              maxLength={50}
              placeholder="eu-west-3"
              value={form.region}
              onChange={(e) => set("region")(e.target.value)}
            />
          </Field>
        </div>

        <div className="grid grid-cols-3 gap-4">
          <Field label="vCPU" htmlFor="srv-cpu" required>
            <Input
              id="srv-cpu"
              type="number"
              required
              min={1}
              max={256}
              value={form.cpuCores}
              onChange={(e) => set("cpuCores")(e.target.value)}
            />
          </Field>
          <Field label="RAM (Go)" htmlFor="srv-ram" required>
            <Input
              id="srv-ram"
              type="number"
              required
              min={1}
              max={4096}
              value={form.ramGb}
              onChange={(e) => set("ramGb")(e.target.value)}
            />
          </Field>
          <Field label="Stockage (Go)" htmlFor="srv-storage" required>
            <Input
              id="srv-storage"
              type="number"
              required
              min={1}
              max={100000}
              value={form.storageGb}
              onChange={(e) => set("storageGb")(e.target.value)}
            />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Adresse IP"
            htmlFor="srv-ip"
            hint="IPv4 ou IPv6, facultative"
          >
            <Input
              id="srv-ip"
              placeholder="10.0.0.12"
              value={form.ipAddress}
              onChange={(e) => set("ipAddress")(e.target.value)}
            />
          </Field>
          {!server && (
            <Field label="Statut initial" htmlFor="srv-status">
              <Select
                id="srv-status"
                value={form.status}
                onChange={(e) => set("status")(e.target.value)}
              >
                {SERVER_STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
      </form>
    </Modal>
  );
}

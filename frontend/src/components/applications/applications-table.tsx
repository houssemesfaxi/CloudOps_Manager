"use client";

import Link from "next/link";
import { useState } from "react";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/modal";
import { FormError } from "@/components/ui/states";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/ui/table";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { canWrite, isAdmin } from "@/lib/permissions";
import type { Application, Role } from "@/types/api";
import { ApplicationFormModal } from "./application-form-modal";

interface Props {
  applications: Application[];
  role?: Role;
  /** Show the server column (hidden on a server's own page). */
  showServer?: boolean;
  /** Reloads the list after an edit or a delete. */
  onChange: () => void;
}

/** Applications table with edit (Admin/DevOps) and delete (Admin). */
export function ApplicationsTable({
  applications,
  role,
  showServer = true,
  onChange,
}: Props) {
  const [editing, setEditing] = useState<Application | null>(null);
  const [deleting, setDeleting] = useState<Application | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    setDeleteError(null);
    try {
      await api.delete(`/applications/${deleting.id}`);
      setDeleting(null);
      onChange();
    } catch (err) {
      setDeleteError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Table>
        <THead>
          <Tr>
            <Th>Application</Th>
            <Th>Version</Th>
            <Th>Statut</Th>
            {showServer && <Th>Serveur</Th>}
            <Th>Projet · environnement</Th>
            <Th>Modifiée le</Th>
            {canWrite(role) && <Th className="text-right">Actions</Th>}
          </Tr>
        </THead>
        <TBody>
          {applications.map((a) => (
            <Tr key={a.id}>
              <Td className="font-medium">{a.name}</Td>
              <Td className="font-mono text-xs">{a.version}</Td>
              <Td>
                <StatusBadge status={a.status} />
              </Td>
              {showServer && (
                <Td className="whitespace-nowrap">
                  <Link
                    href={`/servers/${a.server.id}`}
                    className="text-primary hover:underline"
                  >
                    {a.server.name}
                  </Link>
                  {a.server.status !== "ACTIVE" && (
                    <span className="ml-2">
                      <StatusBadge status={a.server.status} />
                    </span>
                  )}
                </Td>
              )}
              <Td className="whitespace-nowrap">
                {a.environment.project.name}
                <p className="text-xs text-muted-foreground">
                  {a.environment.name} · {a.environment.type}
                </p>
              </Td>
              <Td className="whitespace-nowrap text-muted-foreground">
                {formatDateTime(a.updatedAt)}
              </Td>
              {canWrite(role) && (
                <Td className="whitespace-nowrap text-right">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setEditing(a)}
                  >
                    Modifier
                  </Button>
                  {isAdmin(role) && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-danger"
                      onClick={() => {
                        setDeleteError(null);
                        setDeleting(a);
                      }}
                    >
                      Supprimer
                    </Button>
                  )}
                </Td>
              )}
            </Tr>
          ))}
        </TBody>
      </Table>

      {editing && (
        <ApplicationFormModal
          application={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            onChange();
          }}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        title="Supprimer l’application"
        danger
        confirmLabel="Supprimer"
        loading={busy}
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
        message={
          <div className="flex flex-col gap-3">
            <p>
              Supprimer <strong>{deleting?.name}</strong> (version{" "}
              {deleting?.version}) ?
            </p>
            <FormError message={deleteError} />
          </div>
        }
      />
    </>
  );
}

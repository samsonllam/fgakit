"use client";

import { useEffect, useState } from "react";
import { objectKey, subjectKey, type AccessGrant, type AccessResult, type ObjectRef, type Role } from "@fgakit/core";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { RoleSelect, roleLabel } from "./role-select";
import { SubjectAvatar, subjectDescription, subjectKind } from "./subject-avatar";

export type DirectAccessGrant = Extract<AccessGrant, { source: "direct" }>;

/** A one-line label, for custom UIs and plain-text contexts. */
export function subjectLabel(subject: AccessGrant["subject"]) {
  const description = subjectDescription(subject);
  return description ? `${subject.name} · ${description}` : subject.name;
}

function sourceLabel(grant: AccessGrant) {
  if (grant.source === "direct") return "Direct";
  const via = grant.via;
  return via ? `Via ${via.type}: ${via.name ?? via.id}` : "Inherited · source not listed";
}

function RemoveIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
    strokeLinejoin="round" className="size-4" aria-hidden="true"><path d="M18 6 6 18" /><path d="m6 6 12 12" /></svg>;
}

function DirectRole({ grant, roles, result, onRoleChange, disabled }: {
  grant: DirectAccessGrant; roles: readonly Role[]; result: AccessResult; disabled?: boolean;
  onRoleChange: (grant: DirectAccessGrant, relation: string) => Promise<boolean | void> | boolean | void;
}) {
  // Show the chosen role until fresh access data arrives, so the select does not jump back meanwhile.
  const [draft, setDraft] = useState<string | null>(null);
  useEffect(() => setDraft(null), [result]);
  return <RoleSelect roles={roles} value={draft ?? grant.relation} disabled={disabled} className="w-28"
    label={`Change ${grant.subject.name}’s ${roleLabel(roles, grant.relation)} role`}
    onChange={async (relation) => {
      if (relation === grant.relation) return;
      setDraft(relation);
      if ((await onRoleChange(grant, relation)) === false) setDraft(null);
    }} />;
}

/**
 * Lists direct and inherited access. With `roles` and `onRoleChange`, direct grants get an in-place role picker.
 * Inherited grants can only be changed where they are granted, through `onManageSource`.
 */
export function AccessList({ result, roles, onRoleChange, onRevoke, onManageSource, explanation, disabled, className }: {
  result: AccessResult;
  /** Ordered roles with display labels. Required for the role picker. */
  roles?: readonly Role[];
  /** Return `false` when the change did not happen, to restore the previous value. */
  onRoleChange?: (grant: DirectAccessGrant, relation: string) => Promise<boolean | void> | boolean | void;
  onRevoke?: (grant: DirectAccessGrant) => void;
  onManageSource?: (object: ObjectRef) => void;
  explanation?: { onSelect: (grant: AccessGrant) => void; selected?: AccessGrant; panelId?: string };
  disabled?: boolean;
  className?: string;
}) {
  const seenSubjectsByRole = new Set<string>();
  const directRows = new Map<string, number>();
  return <div className={cn("grid gap-2", className)}>
    {result.incomplete ? <p className="text-xs text-muted-foreground" role="status">Results may be incomplete.</p> : null}
    {result.grants.length === 0 ? <p className="text-sm text-muted-foreground">No one has access yet.</p>
      : <ul className="divide-y">
        {result.grants.map((grant) => {
          const via = grant.source === "inherited" ? grant.via : undefined;
          const subject = subjectKey(grant.subject);
          const key = `${subject}:${grant.relation}`;
          const canExplain = explanation && !seenSubjectsByRole.has(key);
          seenSubjectsByRole.add(key);
          // Key direct rows by subject, not role, so a role change keeps the row (and keyboard focus) in place.
          const occurrence = directRows.get(subject) ?? 0;
          if (grant.source === "direct") directRows.set(subject, occurrence + 1);
          const rowKey = grant.source === "direct" ? `direct:${subject}:${occurrence}`
            : `inherited:${key}:${via ? objectKey(via) : ""}`;
          const description = subjectDescription(grant.subject);
          const name = grant.subject.name;
          return <li key={rowKey} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
            <SubjectAvatar subject={grant.subject} />
            <div className="grid min-w-0 flex-1 basis-40">
              <span className="flex min-w-0 items-center gap-2">
                <span className="truncate text-sm font-medium">{name}</span>
                {subjectKind(grant.subject) === "agent" ? <Badge variant="secondary">AI agent</Badge> : null}
              </span>
              <span className="truncate text-xs text-muted-foreground">
                {[subjectKind(grant.subject) === "agent" ? undefined : description, sourceLabel(grant)].filter(Boolean).join(" · ")}
              </span>
            </div>
            <div className="ms-auto flex items-center gap-1">
              {grant.source === "direct" && roles?.length && onRoleChange
                ? <DirectRole grant={grant} roles={roles} result={result} onRoleChange={onRoleChange} disabled={disabled} />
                : <Badge variant="outline">{roleLabel(roles, grant.relation)}</Badge>}
              {grant.source === "direct" && onRevoke
                ? <Button type="button" variant="ghost" size="icon" disabled={disabled} onClick={() => onRevoke(grant)}
                  aria-label={`Remove ${name}’s ${grant.relation} access`} title="Remove access"><RemoveIcon /></Button>
                : via && onManageSource
                  ? <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => onManageSource(via)}>
                    Manage {via.name ?? via.id}</Button>
                  : null}
              {canExplain ? <Button type="button" variant="ghost" size="sm" disabled={disabled}
                aria-label={`Why? ${name}’s ${grant.relation} access`}
                aria-controls={explanation.panelId}
                aria-expanded={!!explanation.selected && explanation.selected.relation === grant.relation &&
                  subjectKey(explanation.selected.subject) === subject}
                onClick={() => explanation.onSelect(grant)}>Why?</Button> : null}
            </div>
          </li>;
        })}
      </ul>}
  </div>;
}

"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { ObjectRef, Role, Subject } from "@fgakit/core";
import { useAccess, useChangeRole, useGrant, useRevoke } from "@fgakit/react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { AccessList } from "./access-list";
import { RoleSelect, roleLabel } from "./role-select";
import { SubjectSearch, type SubjectSearchHandle } from "./subject-search";

function LinkIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
    strokeLinejoin="round" className="size-4" aria-hidden="true">
    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
  </svg>;
}

type Notice = { message: string; error?: boolean };

/**
 * A sharing dialog for one resource. Render it while open and unmount it from `onClose`.
 * Every change goes through your server's share routes, which authorize it again.
 */
export function ShareDialog({ object, name, roles, url, defaultRole, onChange, onManageSource, onClose, className }: {
  object: ObjectRef;
  name: string;
  /** Ordered from least to most privileged, matching the server policy. */
  roles: readonly Role[];
  /** The resource's address. When set, the dialog offers a Copy link button. It does not change access. */
  url?: string;
  /** The role preselected for new grants. Defaults to the least privileged role. */
  defaultRole?: string;
  onChange?: () => void;
  onManageSource?: (object: ObjectRef) => void;
  onClose: () => void;
  className?: string;
}) {
  const heading = useId();
  const search = useRef<SubjectSearchHandle>(null);
  const [trigger] = useState(() => typeof document === "undefined" ? null : document.activeElement);
  const [selected, setSelected] = useState<Subject | null>(null);
  const [relation, setRelation] = useState(defaultRole ?? roles[0]?.relation ?? "");
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const access = useAccess(object);
  const grant = useGrant();
  const revoke = useRevoke();
  const changeRole = useChangeRole();
  const busy = useRef(false);
  const mounted = useRef(false);

  // Return focus to the control that opened the dialog, whichever primitive library renders it.
  // The microtask skips the simulated unmount of React Strict Mode.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      queueMicrotask(() => {
        if (!mounted.current && trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
      });
    };
  }, [trigger]);

  async function run(action: () => Promise<void>, success: string) {
    if (busy.current) return false;
    busy.current = true;
    setPending(true);
    setNotice(null);
    try {
      await action();
      access.refresh();
      onChange?.();
      setNotice({ message: success });
      return true;
    } catch (error) {
      access.refresh();
      setNotice({ message: error instanceof Error ? error.message : "Could not update access.", error: true });
      return false;
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  async function share() {
    if (!selected || !relation) return;
    const target = selected;
    if (await run(() => grant({ object, subject: target, relation }), `Shared with ${target.name}.`)) search.current?.reset();
  }

  async function copyLink() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setNotice({ message: "Link copied." });
    } catch {
      setNotice({ message: "Could not copy the link.", error: true });
    }
  }

  return <Dialog open onOpenChange={(open) => {
    if (open || search.current?.dismissList()) return;
    if (!busy.current) onClose();
  }}>
    <DialogContent className={cn("max-h-[calc(100dvh-2rem)] gap-4 overflow-y-auto sm:max-w-lg", className)}>
      <DialogHeader>
        <DialogTitle>Share {name}</DialogTitle>
        <DialogDescription>Add people, groups or AI agents, or change what they can do.</DialogDescription>
      </DialogHeader>
      <div className="grid gap-1.5">
        <form className="flex flex-col gap-2 sm:flex-row sm:items-start" onSubmit={(event) => {
          event.preventDefault();
          void share();
        }}>
          <SubjectSearch object={object} selected={selected} onSelect={setSelected} controller={search} className="flex-1" />
          <div className="flex gap-2">
            <RoleSelect roles={roles} value={relation} onChange={setRelation} label="Role for new access" className="flex-1 sm:w-28" />
            <Button type="submit" disabled={!selected || !relation} aria-disabled={pending || undefined}>Share</Button>
          </div>
        </form>
        <p className={cn("min-h-5 text-sm", notice?.error ? "text-destructive" : "text-muted-foreground")}
          role={notice?.error ? "alert" : "status"}>{notice?.message}</p>
      </div>
      <section aria-labelledby={heading} aria-busy={pending || access.loading} className="grid gap-1">
        <h3 id={heading} className="text-sm font-medium">People with access</h3>
        {access.data ? <AccessList result={access.data} roles={roles} onManageSource={onManageSource}
          onRevoke={(row) => void run(() => revoke({ object, subject: row.subject, relation: row.relation }),
            `Removed ${row.subject.name}’s ${row.relation} access.`)}
          onRoleChange={(row, to) => run(() => changeRole({ object, subject: row.subject, from: row.relation, to }),
            `${row.subject.name} is now ${roleLabel(roles, to)}.`)} />
          : access.error ? <p role="alert" className="text-sm text-destructive">{access.error.message}</p>
            : <p role="status" className="text-sm text-muted-foreground">Loading access…</p>}
      </section>
      <DialogFooter className="sm:justify-between">
        {url ? <Button type="button" variant="outline" onClick={() => void copyLink()}><LinkIcon /> Copy link</Button> : <span />}
        <Button type="button" variant="secondary" onClick={() => { if (!busy.current) onClose(); }}>Done</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

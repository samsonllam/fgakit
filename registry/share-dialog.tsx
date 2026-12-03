"use client";

import { useEffect, useId, useRef, useState } from "react";
import { type ObjectRef, type Role, type Subject } from "@fgakit/core";
import { useAccess, useGrant, useRevoke } from "@fgakit/react";
import { AccessList } from "./access-list";
import { SubjectSearch } from "./subject-search";
import { RoleSelect } from "./role-select";
import "./fgakit.css";

export function ShareDialog({ object, name, roles, onChange, onManageSource, onClose }: {
  object: ObjectRef; name: string; roles: readonly Role[];
  onChange?: () => void;
  onManageSource?: (object: ObjectRef) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [selected, setSelected] = useState<Subject | null>(null);
  const [relation, setRelation] = useState(roles[0]?.relation ?? "");
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<{ message: string; error?: boolean } | null>(null);
  const access = useAccess(object);
  const grant = useGrant();
  const revoke = useRevoke();

  useEffect(() => {
    const modal = dialog.current;
    if (!modal) return;
    const trigger = document.activeElement;
    modal.showModal();
    modal.querySelector("input")?.focus();
    return () => {
      modal.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, []);

  async function update(action: "grant" | "revoke", target: Subject, role: string) {
    setPending(true);
    setNotice(null);
    try {
      await (action === "grant" ? grant : revoke)({ object, subject: target, relation: role });
      access.refresh();
      onChange?.();
      setNotice({ message: action === "grant" ? `Shared with ${target.name}.` : `Removed ${target.name}’s ${role} access.` });
    } catch (error) {
      setNotice({ message: error instanceof Error ? error.message : "Could not update access.", error: true });
    } finally {
      setPending(false);
    }
  }

  return <dialog ref={dialog} className="fgakit-dialog" aria-labelledby={title} onCancel={(event) => {
    event.preventDefault();
    if (!pending) onClose();
  }}>
    <header>
      <div><p className="eyebrow">SHARING SETTINGS</p><h2 id={title}>Share {name}</h2></div>
      <button type="button" disabled={pending} onClick={onClose}>Close</button>
    </header>
    <SubjectSearch object={object} onSelect={setSelected} disabled={pending} />
    <form className="fgakit-form" onSubmit={(event) => {
      event.preventDefault();
      if (selected && relation && !pending) void update("grant", selected, relation);
    }}>
      <RoleSelect roles={roles} value={relation} onChange={setRelation} disabled={pending} />
      <button className="fgakit-primary" type="submit" disabled={!selected || !relation || pending}>Grant access</button>
    </form>
    <section aria-label="Current access" className="fgakit-current">
      <h3>Who has access</h3>
      {access.loading ? <p role="status">Loading access…</p> : null}
      {access.error ? <p role="alert">{access.error.message}</p> : null}
      {access.data ? <AccessList result={access.data} disabled={pending}
        onRevoke={(row) => { if (!pending) void update("revoke", row.subject, row.relation); }} onManageSource={onManageSource} /> : null}
    </section>
    <p className="fgakit-status" role={notice?.error ? "alert" : "status"}>{notice?.message}</p>
  </dialog>;
}

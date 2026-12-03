"use client";

import { objectKey, subjectKey, type AccessGrant, type AccessResult, type ObjectRef } from "@fgakit/core";
import "./fgakit.css";

export function subjectLabel(subject: AccessGrant["subject"]) {
  return subject.memberCount === undefined ? subject.name
    : `${subject.name} (${subject.memberCount} ${subject.memberCount === 1 ? "member" : "members"})`;
}

export function AccessList({ result, onRevoke, onManageSource, disabled }: {
  result: AccessResult;
  onRevoke?: (grant: Extract<AccessGrant, { source: "direct" }>) => void;
  onManageSource?: (object: ObjectRef) => void;
  disabled?: boolean;
}) {
  return <>
    {result.incomplete ? <p className="fgakit-notice" role="status">Results may be incomplete.</p> : null}
    {result.grants.length === 0 ? <p>No access entries to show.</p> : <ul className="fgakit-access">
      {result.grants.map((grant) => {
        const via = grant.source === "inherited" ? grant.via : undefined;
        const sourceLabel = grant.source === "direct" ? "Direct"
          : via ? `via ${via.type}: ${via.name ?? via.id}` : "Inherited · source not listed";
        return <li key={`${subjectKey(grant.subject)}:${grant.relation}:${grant.source}:${via ? objectKey(via) : ""}`}>
          <strong>{subjectLabel(grant.subject)}</strong>
          <span className="fgakit-source">{grant.relation} · {sourceLabel}</span>
          {grant.source === "direct" && onRevoke
            ? <button type="button" disabled={disabled} onClick={() => onRevoke(grant)} aria-label={`Remove ${grant.subject.name}’s ${grant.relation} access`}>Remove</button>
            : via && onManageSource
              ? <button type="button" disabled={disabled} onClick={() => onManageSource(via)}>Manage {via.name ?? via.id}</button>
              : null}
        </li>;
      })}
    </ul>}
  </>;
}

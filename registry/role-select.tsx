"use client";

import type { Role } from "@fgakit/core";
import "./fgakit.css";

export function RoleSelect({ roles, value, onChange, disabled }: {
  roles: readonly Role[]; value: string; onChange: (relation: string) => void; disabled?: boolean;
}) {
  return <label>Role <select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
    {roles.map((role) => <option key={role.relation} value={role.relation}>{role.label ?? role.relation}</option>)}
  </select></label>;
}

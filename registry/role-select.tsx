"use client";

import type { Role } from "@fgakit/core";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";

export function roleLabel(roles: readonly Role[] | undefined, relation: string) {
  return roles?.find((role) => role.relation === relation)?.label ?? relation;
}

/** A native select keeps role picking identical across shadcn bases and accessible on touch devices. */
export function RoleSelect({ roles, value, onChange, disabled, label = "Role", className }: {
  roles: readonly Role[];
  value: string;
  onChange: (relation: string) => void;
  disabled?: boolean;
  /** Accessible name for the select. */
  label?: string;
  className?: string;
}) {
  return <NativeSelect aria-label={label} value={value} disabled={disabled} className={className}
    onChange={(event) => onChange(event.target.value)}>
    {roles.map((role) => <NativeSelectOption key={role.relation} value={role.relation}>
      {role.label ?? role.relation}
    </NativeSelectOption>)}
  </NativeSelect>;
}

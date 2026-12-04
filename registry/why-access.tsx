"use client";

import { useId } from "react";
import { objectKey, type AccessStep, type ObjectRef, type Subject } from "@fgakit/core";
import { useExplanation } from "@fgakit/react";
import { cn } from "@/lib/utils";

function describe(step: AccessStep) {
  const { kind, object, relation } = step;
  const label = object.name ?? objectKey(object);
  if (kind === "direct") return relation === "member" ? `Member of ${label}` : `${relation} granted on ${label}`;
  if (kind === "inherited") return `${relation} on ${label} via ${step.viaRelation}`;
  return `${relation} on ${label}`;
}

/** Explains, on demand, how the engine grants a subject a relation. Paths read from the subject to the resource. */
export function WhyAccess({ object, subject, relation, className }: {
  object: ObjectRef; subject: Subject; relation: string; className?: string;
}) {
  const heading = useId();
  const { data, loading, error } = useExplanation(object, subject, relation);
  return <section aria-labelledby={heading} aria-busy={loading}
    className={cn("grid gap-3 rounded-lg border bg-card p-4 text-sm text-card-foreground [overflow-wrap:anywhere]", className)}>
    <h4 id={heading} className="font-medium">{data?.allowed
      ? `Why ${subject.name} has ${relation} access`
      : `Check ${subject.name}’s ${relation} access`}</h4>
    {loading ? <p role="status" className="text-muted-foreground">Checking access…</p> : null}
    {error ? <p role="alert" className="text-destructive">Could not load the access explanation.</p> : null}
    {data?.allowed === false ? <p role="status" className="text-muted-foreground">{subject.name} does not have this access.</p> : null}
    {data?.allowed && data.incomplete
      ? <p role="status" className="text-xs text-muted-foreground">Access is allowed, but the explanation is incomplete.</p> : null}
    {data?.allowed && data.paths.map((steps, index) =>
      <ol key={index} aria-label={`Access path ${index + 1}`} className="grid gap-2 border-s ps-4">
        {steps.map((step, stepIndex) => <li key={stepIndex}
          className="relative before:absolute before:top-1.5 before:-left-[1.3rem] before:size-2 before:rounded-full before:bg-primary before:content-['']">
          {describe(step)}
        </li>)}
      </ol>,
    )}
  </section>;
}

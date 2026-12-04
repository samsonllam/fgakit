"use client";

import { useId } from "react";
import { objectKey, type AccessStep, type ObjectRef, type Subject } from "@fgakit/core";
import { useExplanation } from "@fgakit/react";
import "./fgakit.css";

function describe(step: AccessStep) {
  const { kind, object, relation } = step;
  const label = object.name ?? objectKey(object);
  if (kind === "direct") return relation === "member" ? `Member of ${label}` : `${relation} granted on ${label}`;
  if (kind === "inherited") return `${relation} on ${label} via ${step.viaRelation}`;
  return `${relation} on ${label}`;
}

export function WhyAccess({ object, subject, relation }: { object: ObjectRef; subject: Subject; relation: string }) {
  const heading = useId();
  const { data, loading, error } = useExplanation(object, subject, relation);
  return <section className="fgakit-why" aria-labelledby={heading} aria-busy={loading}>
    <h4 id={heading}>{data?.allowed
      ? `Why ${subject.name} has ${relation} access`
      : `Check ${subject.name}’s ${relation} access`}</h4>
    {loading && <p role="status">Checking access…</p>}
    {error && <p role="alert">Could not load the access explanation.</p>}
    {data?.allowed === false && <p role="status">{subject.name} does not have this access.</p>}
    {data?.allowed && data.incomplete && <p className="fgakit-notice" role="status">Access is allowed, but the explanation is incomplete.</p>}
    {data?.allowed && data.paths.map((steps, index) =>
      <ol key={index} aria-label={`Access path ${index + 1}`}>
        {steps.map((step, stepIndex) => <li key={stepIndex}>{describe(step)}</li>)}
      </ol>,
    )}
  </section>;
}

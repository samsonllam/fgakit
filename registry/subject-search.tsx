"use client";

import { useState, type FormEvent } from "react";
import { subjectKey, type ObjectRef, type Subject } from "@fgakit/core";
import { useSubjectSearch } from "@fgakit/react";
import { subjectLabel } from "./access-list";
import "./fgakit.css";

export function SubjectSearch({ object, onSelect, disabled }: {
  object: ObjectRef; onSelect: (subject: Subject | null) => void; disabled?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState("");
  const search = useSubjectSearch(object, submittedQuery ?? "", submittedQuery !== null);

  function find(event: FormEvent) {
    event.preventDefault();
    if (disabled) return;
    onSelect(null);
    setSelectedKey("");
    const next = query.trim();
    if (next === submittedQuery) search.refresh();
    else setSubmittedQuery(next);
  }

  return <>
    <form className="fgakit-form" onSubmit={find}>
      <label>Find a person, group or agent <input name="query" autoComplete="off" maxLength={100} value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      <button type="submit" disabled={disabled}>Search</button>
    </form>
    {search.loading ? <p role="status">Searching…</p> : null}
    {search.error ? <p role="alert">{search.error.message}</p> : null}
    {search.data && search.data.subjects.length === 0 ? <p>No matching people, groups or agents.</p> : null}
    {search.data?.subjects.length ? <label>Share with <select disabled={disabled} value={selectedKey} onChange={(event) => {
      const key = event.target.value;
      setSelectedKey(key);
      onSelect(search.data?.subjects.find((subject) => subjectKey(subject) === key) ?? null);
    }}>
      <option value="">Choose a sharing recipient</option>
      {search.data.subjects.map((subject) => <option key={subjectKey(subject)} value={subjectKey(subject)}>{subjectLabel(subject)}</option>)}
    </select></label> : null}
  </>;
}

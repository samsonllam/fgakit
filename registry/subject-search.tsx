"use client";

import { useEffect, useId, useImperativeHandle, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { subjectKey, type ObjectRef, type Subject } from "@fgakit/core";
import { useSubjectSearch } from "@fgakit/react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { SubjectAvatar, subjectDescription } from "./subject-avatar";

export type SubjectSearchHandle = {
  /** Close the suggestions if they are open, or were just closed by Escape. Returns whether it did. */
  dismissList(): boolean;
  /** Clear the text and selection and focus the input. */
  reset(): void;
};

function optionLabel(subject: Subject) {
  const description = subjectDescription(subject);
  return description ? `${subject.name}, ${description}` : subject.name;
}

/**
 * An ARIA 1.2 combobox with a list popup. It searches as you type after a short pause; arrow keys move
 * through suggestions, Enter picks one, and Escape closes the list before it closes a surrounding dialog.
 */
export function SubjectSearch({
  object, selected, onSelect, disabled, controller, className,
  label = "Add people, groups or agents", placeholder = "Add people, groups or agents", delay = 250,
}: {
  object: ObjectRef;
  selected: Subject | null;
  onSelect: (subject: Subject | null) => void;
  disabled?: boolean;
  /** Lets a surrounding dialog coordinate Escape and reset after sharing. */
  controller?: Ref<SubjectSearchHandle>;
  className?: string;
  label?: string;
  placeholder?: string;
  /** Debounce in milliseconds before searching. */
  delay?: number;
}) {
  const id = useId();
  const listId = `${id}-list`;
  const root = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [open, setOpen] = useState(false);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const openRef = useRef(false);
  const escapedRef = useRef(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), delay);
    return () => clearTimeout(timer);
  }, [query, delay]);

  const typed = query.trim();
  const expanded = open && typed.length > 0 && !selected;
  openRef.current = expanded;
  const search = useSubjectSearch(object, debounced, expanded && debounced.length > 0);
  const settled = debounced === typed && !search.loading;
  const results = expanded ? search.data?.subjects ?? [] : [];
  const activeIndex = results.length ? Math.max(0, results.findIndex((subject) => subjectKey(subject) === activeKey)) : -1;
  const message = !settled ? "Searching…"
    : search.error ? "Could not search. Try again."
      : results.length ? `${results.length} ${results.length === 1 ? "suggestion" : "suggestions"}`
        : "No matching people, groups or agents.";

  function close() {
    openRef.current = false;
    setOpen(false);
  }

  function choose(subject: Subject) {
    setQuery(subject.name);
    close();
    onSelect(subject);
  }

  useImperativeHandle(controller, () => ({
    dismissList() {
      const dismissed = openRef.current || escapedRef.current;
      if (openRef.current) close();
      return dismissed;
    },
    reset() {
      setQuery("");
      setDebounced("");
      close();
      onSelect(null);
      root.current?.querySelector("input")?.focus();
    },
  }), [onSelect]);

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!expanded) {
        setOpen(true);
        return;
      }
      if (!results.length) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActiveKey(subjectKey(results[(activeIndex + step + results.length) % results.length]));
    } else if (event.key === "Enter" && expanded && activeIndex >= 0) {
      event.preventDefault();
      choose(results[activeIndex]);
    } else if (event.key === "Escape" && expanded) {
      // A dialog may see this Escape before or after us; dismissList() tells it to stay open.
      event.preventDefault();
      escapedRef.current = true;
      setTimeout(() => { escapedRef.current = false; }, 0);
      close();
    }
  }

  const avatar = selected ? <SubjectAvatar subject={selected} className="size-5" /> : null;
  return <div ref={root} className={cn("relative grid gap-1.5", className)}>
    <label htmlFor={`${id}-input`} className="sr-only">{label}</label>
    <div className="relative">
      {avatar ? <span className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2">{avatar}</span> : null}
      <Input id={`${id}-input`} role="combobox" autoComplete="off" spellCheck={false} maxLength={100}
        placeholder={placeholder} disabled={disabled} value={query}
        aria-autocomplete="list" aria-expanded={expanded && results.length > 0}
        aria-controls={expanded && results.length > 0 ? listId : undefined}
        aria-activedescendant={activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
        className={cn(selected && "pl-9")}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
          setActiveKey(null);
          if (selected) onSelect(null);
        }}
        onKeyDown={onKeyDown}
        onBlur={close} />
    </div>
    {expanded ? <div className="rounded-lg border bg-popover p-1 text-popover-foreground shadow-md">
      <p role="status" className={results.length ? "sr-only" : "px-2 py-1.5 text-sm text-muted-foreground"}>{message}</p>
      {results.length ? <ul id={listId} role="listbox" aria-label="Suggestions" className="max-h-60 overflow-y-auto">
        {results.map((subject, index) => {
          const description = subjectDescription(subject);
          return <li key={subjectKey(subject)} id={`${listId}-${index}`} role="option" aria-selected={index === activeIndex}
            aria-label={optionLabel(subject)}
            className={cn("flex cursor-default items-center gap-3 rounded-md px-2 py-1.5 text-sm select-none",
              index === activeIndex && "bg-accent text-accent-foreground")}
            onMouseDown={(event) => event.preventDefault()}
            onMouseMove={() => setActiveKey(subjectKey(subject))}
            onClick={() => choose(subject)}>
            <SubjectAvatar subject={subject} />
            <span className="grid min-w-0 flex-1">
              <span className="truncate font-medium">{subject.name}</span>
              {description ? <span className="truncate text-xs text-muted-foreground">{description}</span> : null}
            </span>
          </li>;
        })}
      </ul> : null}
    </div> : null}
  </div>;
}

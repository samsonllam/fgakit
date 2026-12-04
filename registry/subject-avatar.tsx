"use client";

import type { Subject, SubjectRef } from "@fgakit/core";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

export type SubjectKind = "person" | "group" | "agent";

/** Agents are `agent` subjects. Usersets such as `group#member`, or subjects with a member count, are groups. */
export function subjectKind(subject: SubjectRef & { memberCount?: number }): SubjectKind {
  if (subject.type === "agent") return "agent";
  return subject.relation || subject.memberCount !== undefined ? "group" : "person";
}

export function subjectDescription(subject: Subject) {
  const kind = subjectKind(subject);
  if (kind === "agent") return "AI agent";
  if (kind === "person") return undefined;
  if (subject.memberCount === undefined) return "Group";
  return `Group · ${subject.memberCount} ${subject.memberCount === 1 ? "member" : "members"}`;
}

function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const picked = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return picked.map((word) => Array.from(word)[0] ?? "").join("").toUpperCase() || "?";
}

/** Only load http(s) URLs or same-origin paths. */
function imageSource(url?: string) {
  if (!url) return undefined;
  if (url.startsWith("/") && !url.startsWith("//")) return url;
  try {
    const { protocol } = new URL(url);
    return protocol === "https:" || protocol === "http:" ? url : undefined;
  } catch {
    return undefined;
  }
}

function GroupGlyph() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
    strokeLinejoin="round" className="size-4" aria-hidden="true">
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" />
    <path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </svg>;
}

function AgentGlyph() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
    strokeLinejoin="round" className="size-4" aria-hidden="true">
    <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" /><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />
  </svg>;
}

/** People are round with initials, groups are square with a group glyph, and AI agents use the primary color. */
export function SubjectAvatar({ subject, className }: { subject: Subject; className?: string }) {
  const kind = subjectKind(subject);
  const square = kind !== "person";
  const src = imageSource(subject.avatarUrl);
  return <Avatar aria-hidden="true" data-kind={kind}
    className={cn("size-8 shrink-0", square && "rounded-md after:rounded-md", className)}>
    {src ? <AvatarImage src={src} alt="" className={cn(square && "rounded-md")} /> : null}
    <AvatarFallback className={cn("text-xs font-medium",
      square && "rounded-md",
      kind === "group" && "bg-secondary text-secondary-foreground",
      kind === "agent" && "bg-primary text-primary-foreground")}>
      {kind === "group" ? <GroupGlyph /> : kind === "agent" ? <AgentGlyph /> : initials(subject.name)}
    </AvatarFallback>
  </Avatar>;
}

"use client";

import { createContext, createElement, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import {
  objectKey, subjectKey,
  type AccessExplanation, type AccessResult, type GrantInput, type ObjectRef, type RoleChangeInput, type Subject, type SubjectRef,
} from "@fgakit/core";

/** Send only the reference, not display fields such as names or avatars. */
function ref({ type, id, relation }: SubjectRef): SubjectRef {
  return relation ? { type, id, relation } : { type, id };
}

function errorMessage(status: number, code?: string) {
  if (code === "last_owner") return "Keep at least one owner.";
  if (code === "conflict") return "Access changed at the same time. Try again.";
  if (status === 401) return "Sign in again to manage sharing.";
  if (status === 403) return "You don’t have permission to make this change.";
  return `Sharing request failed (${status}).`;
}

export class ShareError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, code?: string) {
    super(errorMessage(status, code));
    this.name = "ShareError";
    this.status = status;
    this.code = code;
  }
}

export function createShareClient({
  basePath = "/api/share",
  fetcher = globalThis.fetch,
}: { basePath?: string; fetcher?: typeof fetch } = {}) {
  const base = basePath.replace(/\/$/, "");
  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await fetcher(`${base}/${path}`, { credentials: "same-origin", cache: "no-store", ...init });
    if (!response.ok) {
      const body: unknown = await response.json().catch(() => null);
      const code = body && typeof body === "object" && "error" in body && typeof body.error === "string" ? body.error : undefined;
      throw new ShareError(response.status, code);
    }
    if (response.status === 204) return undefined as T;
    return await response.json() as T;
  }

  function get<T>(path: string, object: ObjectRef, params: Record<string, string>, signal?: AbortSignal) {
    const query = new URLSearchParams({ object: objectKey(object), ...params });
    return request<T>(`${path}?${query}`, { signal });
  }

  function post(path: string, body: object) {
    return request<void>(path, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
  }

  function mutate(path: string, { object, subject, relation }: GrantInput) {
    return post(path, { object: objectKey(object), subject: ref(subject), relation });
  }

  return {
    can: (object: ObjectRef, relation: string, signal?: AbortSignal) => get<{ allowed: boolean }>("can", object, { relation }, signal),
    access: (object: ObjectRef, signal?: AbortSignal) => get<AccessResult>("access", object, {}, signal),
    explain: (object: ObjectRef, subject: SubjectRef, relation: string, signal?: AbortSignal) =>
      get<AccessExplanation>("explain", object, { subject: subjectKey(subject), relation }, signal),
    search: (object: ObjectRef, query: string, signal?: AbortSignal) =>
      get<{ subjects: Subject[] }>("search", object, { q: query }, signal),
    grant: (input: GrantInput) => mutate("grant", input),
    revoke: (input: GrantInput) => mutate("revoke", input),
    /**
     * Replace a direct role in one server request. Rejects with code `last_owner` when that would remove the last
     * owner, or `conflict` when the change kept conflicting with others and can be sent again.
     */
    changeRole: ({ object, subject, from, to }: RoleChangeInput) =>
      post("change", { object: objectKey(object), subject: ref(subject), from, to }),
  };
}

export type ShareClient = ReturnType<typeof createShareClient>;
const Context = createContext<ShareClient | null>(null);

export function ShareProvider({ client, children }: { client: ShareClient; children: ReactNode }) {
  return createElement(Context.Provider, { value: client }, children);
}

function useShareClient() {
  const client = useContext(Context);
  if (!client) throw new Error("Wrap fgakit hooks in ShareProvider");
  return client;
}

function useRead<T>(load: (signal: AbortSignal) => Promise<T>, enabled: boolean) {
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<{ load: typeof load; version: number; data?: T; error?: Error }>();
  const refresh = useCallback(() => setVersion((value) => value + 1), []);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void load(controller.signal).then(
      (data) => { if (!controller.signal.aborted) setResult({ load, version, data }); },
      (error: unknown) => {
        if (!controller.signal.aborted) setResult({ load, version, error: error instanceof Error ? error : new Error("Request failed") });
      },
    );
    return () => controller.abort();
  }, [load, version, enabled]);

  const active = enabled && result?.load === load && result.version === version ? result : undefined;
  // While refreshing the same read, keep showing the last data so lists and their focus stay in place.
  const previous = enabled && !active && result?.load === load ? result.data : undefined;
  return { data: active ? active.data : previous, error: active?.error, loading: enabled && !active, refresh };
}

export function useCan({ type, id }: ObjectRef, relation: string, enabled = true) {
  const client = useShareClient();
  const load = useCallback((signal: AbortSignal) => client.can({ type, id }, relation, signal), [client, type, id, relation]);
  const state = useRead(load, enabled);
  return { ...state, allowed: state.data?.allowed === true };
}

export function useAccess({ type, id }: ObjectRef, enabled = true) {
  const client = useShareClient();
  const load = useCallback((signal: AbortSignal) => client.access({ type, id }, signal), [client, type, id]);
  return useRead(load, enabled);
}

export function useExplanation(
  { type, id }: ObjectRef,
  { type: targetType, id: targetId, relation: targetRelation }: SubjectRef,
  relation: string,
  enabled = true,
) {
  const client = useShareClient();
  const load = useCallback((signal: AbortSignal) =>
    client.explain({ type, id }, { type: targetType, id: targetId, relation: targetRelation }, relation, signal),
  [client, type, id, targetType, targetId, targetRelation, relation]);
  return useRead(load, enabled);
}

export function useSubjectSearch({ type, id }: ObjectRef, query: string, enabled = true) {
  const client = useShareClient();
  const load = useCallback((signal: AbortSignal) => client.search({ type, id }, query, signal), [client, type, id, query]);
  return useRead(load, enabled);
}

export function useGrant() {
  return useShareClient().grant;
}

export function useRevoke() {
  return useShareClient().revoke;
}

export function useChangeRole() {
  return useShareClient().changeRole;
}

export function Can({ object, relation, children, fallback = null }: {
  object: ObjectRef; relation: string; children: ReactNode | ((allowed: boolean) => ReactNode); fallback?: ReactNode;
}) {
  const { allowed } = useCan(object, relation);
  return typeof children === "function" ? children(allowed) : allowed ? children : fallback;
}

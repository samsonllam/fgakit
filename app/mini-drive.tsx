"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { BuildingIcon, FileTextIcon, FolderIcon, InfoIcon, LockIcon, RotateCcwIcon } from "lucide-react";
import { objectKey, subjectKey, type AccessGrant, type ObjectRef, type Role, type Subject } from "@fgakit/core";
import { createShareClient, ShareProvider, useAccess, useCan } from "@fgakit/react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AccessList } from "@/components/fgakit/access-list";
import { ShareDialog } from "@/components/fgakit/share-dialog";
import { SubjectAvatar } from "@/components/fgakit/subject-avatar";
import { WhyAccess } from "@/components/fgakit/why-access";
import { ThemeToggle } from "./theme-toggle";

type Person = "alice" | "bob" | "agent";
type View = { person: Person; content: string | null };
type Resource = ObjectRef & { name: string };
const repository = "https://github.com/samsonllam/fgakit";
const studio = { type: "workspace", id: "studio", name: "Studio" };
const marketing = { type: "folder", id: "marketing", name: "Marketing" };
const brief = { type: "doc", id: "brief", name: "Launch brief" };
const resources = [studio, marketing, brief];
const roles: Role[] = [
  { relation: "viewer", label: "Viewer" }, { relation: "editor", label: "Editor" }, { relation: "owner", label: "Owner" },
];
const identities: { person: Person; subject: Subject }[] = [
  { person: "alice", subject: { type: "user", id: "alice", name: "Alice" } },
  { person: "bob", subject: { type: "user", id: "bob", name: "Bob" } },
  { person: "agent", subject: { type: "agent", id: "brief-assistant", name: "Brief Assistant" } },
];

async function readDocument(fetcher: typeof fetch) {
  const response = await fetcher("/api/demo/document", { cache: "no-store" });
  if (response.status === 403) return null;
  if (!response.ok) throw new Error("Could not read the document.");
  return (await response.json() as { content: string }).content;
}

function GitHubIcon() {
  return <svg viewBox="0 0 24 24" fill="currentColor" className="size-4" aria-hidden="true">
    <path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.53-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.08-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.82 1.19 3.08 0 4.41-2.69 5.38-5.25 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z" />
  </svg>;
}

function Row({ icon, kind, title, action, children }: {
  icon: ReactNode; kind: string; title: ReactNode; action?: ReactNode; children?: ReactNode;
}) {
  return <div className="rounded-xl border bg-card text-card-foreground">
    <div className="flex flex-wrap items-center gap-3 p-3 sm:p-4">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground [&_svg]:size-4.5" aria-hidden="true">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-xs text-muted-foreground">{kind}</p>
        {title}
      </div>
      {action}
    </div>
    {children}
  </div>;
}

/** Re-check a permission after sharing changes without remounting, so focus can return to the button. */
function useOwner(resource: Resource, revision: number) {
  const { allowed, refresh } = useCan(resource, "owner");
  useEffect(() => {
    if (revision) refresh();
  }, [revision, refresh]);
  return allowed;
}

function ShareButton({ resource, revision, primary, onShare }: {
  resource: Resource; revision: number; primary?: boolean; onShare: (resource: Resource) => void;
}) {
  return useOwner(resource, revision)
    ? <Button type="button" variant={primary ? "default" : "outline"} size="sm" onClick={() => onShare(resource)}>
      Share {resource.name}
    </Button>
    : null;
}

function DocumentAccess({ revision, onManageSource }: { revision: number; onManageSource: (object: ObjectRef) => void }) {
  const access = useAccess(brief);
  const panelId = useId();
  const [selected, setSelected] = useState<AccessGrant>();
  const { refresh } = access;
  useEffect(() => {
    if (revision) refresh();
  }, [revision, refresh]);

  function toggle(grant: AccessGrant) {
    setSelected((current) => current?.relation === grant.relation &&
      subjectKey(current.subject) === subjectKey(grant.subject) ? undefined : grant);
  }

  return <section className="grid gap-2 border-t p-3 sm:p-4" aria-labelledby="document-access">
    <h3 id="document-access" className="text-sm font-medium">Who can access Launch brief</h3>
    {access.data ? <AccessList result={access.data} roles={roles} onManageSource={onManageSource}
      explanation={{ onSelect: toggle, selected, panelId }} />
      : access.error ? <p role="alert" className="text-sm text-destructive">{access.error.message}</p>
        : <p role="status" className="text-sm text-muted-foreground">Loading access…</p>}
    <div id={panelId}>
      {selected ? <WhyAccess object={brief} subject={selected.subject} relation={selected.relation} /> : null}
    </div>
  </section>;
}

function DriveView({ view, onDocumentChanged }: { view: View; onDocumentChanged: () => void }) {
  const [sharing, setSharing] = useState<Resource | null>(null);
  const [revision, setRevision] = useState(0);
  function manageSource(object: ObjectRef) {
    setSharing(resources.find((resource) => objectKey(resource) === objectKey(object)) ?? null);
  }
  const owner = useOwner(brief, revision);
  function share(resource: Resource) {
    return <ShareButton resource={resource} revision={revision} primary={resource === marketing} onShare={setSharing} />;
  }
  return <div className="grid gap-3 p-3 sm:p-5">
    <Row icon={<BuildingIcon />} kind="Workspace" title={<p className="font-medium">Studio</p>} action={share(studio)} />
    <div className="grid gap-3 border-s-2 border-dashed ps-3 sm:ms-4 sm:ps-5">
      <Row icon={<FolderIcon />} kind="Folder" title={<h2 className="font-medium">Marketing</h2>} action={share(marketing)} />
      <div className="border-s-2 border-dashed ps-3 sm:ms-4 sm:ps-5">
        <Row icon={<FileTextIcon />} kind="Document in Marketing" title={<h3 id="launch-brief" className="font-medium">Launch brief</h3>}
          action={share(brief)}>
          <div className="mx-3 mb-3 rounded-lg bg-muted/60 p-3 text-sm sm:mx-4 sm:mb-4">
            {view.content ?? <span className="flex items-center gap-2 text-muted-foreground">
              <LockIcon className="size-4 shrink-0" aria-hidden="true" />Locked. Share Marketing as Alice to give Bob access.
            </span>}
          </div>
          {owner ? <DocumentAccess revision={revision} onManageSource={manageSource} /> : null}
        </Row>
      </div>
    </div>
    {sharing ? <ShareDialog key={objectKey(sharing)} object={sharing} name={sharing.name} roles={roles}
      url={new URL(`#${sharing.type}-${sharing.id}`, window.location.href).href}
      onClose={() => setSharing(null)} onManageSource={manageSource}
      onChange={() => { setRevision((value) => value + 1); onDocumentChanged(); }} /> : null}
  </div>;
}

function PreviewNotice() {
  return <aside aria-label="About this preview" className="border-b bg-muted/60">
    <p className="mx-auto flex max-w-5xl gap-2 px-4 py-2.5 text-sm">
      <InfoIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span>
        <strong className="font-medium">Browser preview.</strong> This page runs fgakit’s share handler in your
        browser with an in-memory engine in place of OpenFGA. Nothing you do here leaves this tab.{" "}
        <a href={`${repository}#run-mini-drive`} className="font-medium underline underline-offset-4">Run the real demo with OpenFGA</a>
      </span>
    </p>
  </aside>;
}

/**
 * Mini Drive's page. The server demo sends its API requests to /api/demo. The browser preview passes a
 * `fetcher` that answers them in the tab, and `preview` to say so on the page.
 */
export function MiniDrive({ fetcher = fetch, preview = false }: { fetcher?: typeof fetch; preview?: boolean }) {
  const [client] = useState(() => createShareClient({ basePath: "/api/demo", fetcher }));
  const [view, setView] = useState<View | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  async function switchTo(person: Person) {
    setPending(true);
    setView(null);
    setMessage("");
    try {
      const response = await fetcher("/api/demo/session", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ as: person }),
      });
      if (!response.ok) throw new Error("Could not start the demo session.");
      setView({ person, content: await readDocument(fetcher) });
    } catch {
      setMessage(preview ? "Could not open Mini Drive. Reload the page and try again."
        : "Could not open Mini Drive. Check that OpenFGA is running, then try again.");
    } finally {
      setPending(false);
    }
  }

  async function resetDemo() {
    setPending(true);
    setMessage("");
    try {
      const response = await fetcher("/api/demo/reset", { method: "POST" });
      if (!response.ok) throw new Error("Could not reset the demo.");
      setView(null);
      setMessage("Demo reset. Choose Alice or Bob to start again.");
    } catch {
      setMessage("Could not reset the demo. Try again.");
    } finally {
      setPending(false);
    }
  }

  function refreshDocument() {
    const person = view?.person;
    void readDocument(fetcher).then((content) => {
      setView((current) => current?.person === person && current ? { ...current, content } : current);
    }, () => setMessage("Could not refresh Launch brief. Select the same identity to retry."));
  }

  return <>
    {preview ? <PreviewNotice /> : null}
    <header className="border-b">
      <div className="mx-auto flex h-14 max-w-5xl items-center gap-3 px-4">
        <span className="flex size-7 items-center justify-center rounded-md bg-primary font-mono text-xs font-semibold text-primary-foreground" aria-hidden="true">fg</span>
        <span className="font-semibold">fgakit <span className="font-normal text-muted-foreground">/ Mini Drive</span></span>
        <nav aria-label="Project" className="ms-auto flex items-center gap-1">
          <a href={repository} className="inline-flex h-8 items-center gap-2 rounded-lg px-2.5 text-sm font-medium hover:bg-muted">
            <GitHubIcon />GitHub
          </a>
          <ThemeToggle />
        </nav>
      </div>
    </header>
    <main className="mx-auto grid max-w-5xl gap-8 px-4 pt-10 pb-16 sm:pt-14">
      <section className="grid gap-5 lg:grid-cols-[1fr_minmax(0,26rem)] lg:items-end">
        <div className="grid gap-4">
          <Badge variant="outline">{preview ? "Browser preview · simulated engine" : "OpenFGA sandbox · synthetic data"}</Badge>
          <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">Share the folder. Open the file.</h1>
          <p className="max-w-prose text-muted-foreground">
            fgakit adds Google Docs-style sharing to React apps on OpenFGA or SpiceDB. Start as Bob to see the locked
            file. Then switch to Alice, share Marketing with Bob as Viewer, and switch back to Bob.
          </p>
        </div>
        <div className="grid gap-2 rounded-xl border bg-muted/40 p-4 text-sm">
          <p className="font-medium">Add it to your shadcn app</p>
          <pre className="rounded-lg bg-background p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]"><code>{
            "npx shadcn@latest add https://samsonllam.github.io/fgakit/r/share-dialog.json\nnpm install @fgakit/server @fgakit/openfga"
          }</code></pre>
          <a href={`${repository}#add-sharing-to-your-app`} className="font-medium underline underline-offset-4">Read the five-minute setup on GitHub</a>
        </div>
      </section>
      <section className="overflow-hidden rounded-2xl border bg-background shadow-sm" aria-label="Mini Drive" aria-busy={pending}>
        <nav aria-label="Demo identity" className="flex flex-wrap items-center gap-2 border-b bg-muted/40 p-3 sm:px-5">
          <span className="me-1 text-sm text-muted-foreground">View as</span>
          {identities.map(({ person, subject }) => <Button key={person} type="button" size="sm"
            variant={view?.person === person ? "default" : "outline"} disabled={pending}
            aria-pressed={view?.person === person} onClick={() => void switchTo(person)}>
            <SubjectAvatar subject={subject} className="size-5" />{subject.name}
          </Button>)}
          <Button type="button" variant="ghost" size="sm" className="ms-auto" disabled={pending} onClick={() => void resetDemo()}>
            <RotateCcwIcon />Reset demo
          </Button>
        </nav>
        {view ? <ShareProvider client={client}><DriveView view={view} onDocumentChanged={refreshDocument} /></ShareProvider>
          : <p className="p-5 text-sm text-muted-foreground sm:p-8">Choose Alice, Bob or Brief Assistant to see what they can open.</p>}
        <div className="min-h-9 border-t px-3 py-2 text-sm text-muted-foreground sm:px-5" role="status">{pending ? "Updating Mini Drive…" : message}</div>
      </section>
      <footer className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
        <span>{preview ? "Your changes stay in this tab until you reload it. Not for real data."
          : "Each visitor gets a private sandbox for 30 minutes. Not for real data."}</span>
        <a href={repository} className="underline underline-offset-4">Source on GitHub</a>
        <a href={`${repository}/blob/main/LICENSE`} className="underline underline-offset-4">MIT License</a>
      </footer>
    </main>
  </>;
}

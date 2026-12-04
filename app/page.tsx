"use client";

import { useId, useState } from "react";
import { objectKey, subjectKey, type AccessGrant, type ObjectRef, type Role } from "@fgakit/core";
import { Can, createShareClient, ShareProvider, useAccess } from "@fgakit/react";
import { AccessList } from "../registry/access-list";
import { ShareDialog } from "../registry/share-dialog";
import { WhyAccess } from "../registry/why-access";

type Person = "alice" | "bob" | "agent";
type View = { person: Person; content: string | null };
const client = createShareClient({ basePath: "/api/demo" });
const studio = { type: "workspace", id: "studio", name: "Studio" };
const marketing = { type: "folder", id: "marketing", name: "Marketing" };
const brief = { type: "doc", id: "brief", name: "Launch brief" };
const resources = [studio, marketing, brief];
const roles: Role[] = [
  { relation: "viewer", label: "Viewer" }, { relation: "editor", label: "Editor" }, { relation: "owner", label: "Owner" },
];

async function readDocument() {
  const response = await fetch("/api/demo/document", { cache: "no-store" });
  if (response.status === 403) return null;
  if (!response.ok) throw new Error("Could not read the document.");
  return (await response.json() as { content: string }).content;
}

function DocumentAccess({ onManageSource }: { onManageSource: (object: ObjectRef) => void }) {
  const access = useAccess(brief);
  const panelId = useId();
  const [selected, setSelected] = useState<AccessGrant>();

  function toggle(grant: AccessGrant) {
    setSelected((current) => current?.relation === grant.relation &&
      subjectKey(current.subject) === subjectKey(grant.subject) ? undefined : grant);
  }

  return <section className="access" aria-labelledby="document-access">
    <h3 id="document-access">Who can access Launch brief</h3>
    {access.loading ? <p role="status">Loading access…</p> : null}
    {access.error ? <p role="alert">{access.error.message}</p> : null}
    {access.data ? <AccessList result={access.data} onManageSource={onManageSource}
      explanation={{ onSelect: toggle, selected, panelId }} /> : null}
    <div id={panelId}>
      {selected && <WhyAccess object={brief} subject={selected.subject} relation={selected.relation} />}
    </div>
  </section>;
}

function DriveView({ view, onDocumentChanged }: { view: View; onDocumentChanged: () => void }) {
  const [sharing, setSharing] = useState<typeof brief | null>(null);
  const [revision, setRevision] = useState(0);
  function manageSource(object: ObjectRef) {
    setSharing(resources.find((resource) => objectKey(resource) === objectKey(object)) ?? null);
  }
  return <>
    <div className="studio"><div><p className="eyebrow">WORKSPACE</p><strong>Studio</strong></div>
      <Can key={revision} object={studio} relation="owner">
        <button type="button" onClick={() => setSharing(studio)}>Share Studio</button>
      </Can>
    </div>
    <div className="folder">
      <div className="folder-row">
        <div><p className="eyebrow">FOLDER</p><h2>Marketing</h2></div>
        <Can key={revision} object={marketing} relation="owner">
          <button type="button" className="share" onClick={() => setSharing(marketing)}>Share Marketing</button>
        </Can>
      </div>
      <div className="file-branch">
        <section className="file" aria-labelledby="launch-brief">
          <div className="file-heading"><div><p className="eyebrow">DOCUMENT IN MARKETING</p>
            <h3 id="launch-brief">Launch brief</h3></div>
            <Can key={revision} object={brief} relation="owner">
              <button type="button" onClick={() => setSharing(brief)}>Share Launch brief</button>
            </Can>
          </div>
          <p>{view.content ?? "Locked. Share Marketing as Alice to give Bob access."}</p>
        </section>
        <Can key={revision} object={brief} relation="owner">
          <DocumentAccess onManageSource={manageSource} />
        </Can>
      </div>
    </div>
    {sharing ? <ShareDialog key={objectKey(sharing)} object={sharing} name={sharing.name} roles={roles}
      onClose={() => setSharing(null)} onManageSource={manageSource}
      onChange={() => { setRevision((value) => value + 1); onDocumentChanged(); }} /> : null}
  </>;
}

export default function MiniDrive() {
  const [view, setView] = useState<View | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  async function switchTo(person: Person) {
    setPending(true);
    setView(null);
    setMessage("");
    try {
      const response = await fetch("/api/demo/session", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ as: person }),
      });
      if (!response.ok) throw new Error("Could not start the demo session.");
      setView({ person, content: await readDocument() });
    } catch {
      setMessage("Could not open Mini Drive. Check that OpenFGA is running, then try again.");
    } finally {
      setPending(false);
    }
  }

  async function resetDemo() {
    setPending(true);
    setMessage("");
    try {
      const response = await fetch("/api/demo/reset", { method: "POST" });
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
    void readDocument().then((content) => {
      setView((current) => current?.person === person && current ? { ...current, content } : current);
    }, () => setMessage("Could not refresh Launch brief. Select the same identity to retry."));
  }

  return <main>
    <header className="masthead">
      <span className="wordmark">fgakit <span>/</span> Mini Drive</span>
      <span className="badge">OpenFGA sandbox</span>
    </header>
    <div className="intro">
      <p className="eyebrow">DEMO 01 · INHERITED ACCESS</p>
      <h1>Share the folder.<br />Open the file.</h1>
      <p>Start as Bob to see the locked file. Then switch to Alice, share Marketing with Bob as Viewer, and switch back to Bob.</p>
    </div>
    <section className="workspace" aria-label="Mini Drive" aria-busy={pending}>
      <nav aria-label="Demo identity">
        <span className="eyebrow">VIEW AS</span>
        <button disabled={pending} aria-pressed={view?.person === "alice"} onClick={() => void switchTo("alice")}>Alice</button>
        <button disabled={pending} aria-pressed={view?.person === "bob"} onClick={() => void switchTo("bob")}>Bob</button>
        <button disabled={pending} aria-pressed={view?.person === "agent"} onClick={() => void switchTo("agent")}>Brief Assistant</button>
        <button className="reset-demo" disabled={pending} onClick={() => void resetDemo()}>Reset demo</button>
      </nav>
      {view ? <ShareProvider client={client}><DriveView view={view} onDocumentChanged={refreshDocument} /></ShareProvider>
        : <p className="folder">Choose Alice, Bob or Brief Assistant to see what they can open.</p>}
      <div className="status" role="status">{pending ? "Updating Mini Drive…" : message}</div>
    </section>
  </main>;
}

import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Can, ShareProvider, createShareClient } from "@fgakit/react";
import { project, startExample } from "./app.mjs";

const example = await startExample(0);
try {
  const client = createShareClient({ basePath: `${example.origin}/sharing` });
  const markup = renderToStaticMarkup(createElement(
    ShareProvider, { client },
    createElement(Can, { object: project, relation: "manager", fallback: "Checking…" }, "Share project"),
  ));
  assert.equal(markup, "Checking…", "Permission UI fails closed before the client check");
  const { subjects: [subject] } = await client.search(project, "Jo");
  assert.equal(subject.name, "Jo");
  assert.deepEqual((await client.access(project)).grants, []);
  const grant = { object: project, subject, relation: "viewer" };
  await client.grant(grant);
  assert.deepEqual((await client.access(project)).grants.map((row) => [row.subject.name, row.relation, row.source]), [["Jo", "viewer", "direct"]]);
  await client.revoke(grant);
  assert.deepEqual((await client.access(project)).grants, []);
  console.log(`Independent consumer passed on Node ${process.version}, React ${(await import("react")).version}.`);
} finally {
  await example.close();
}

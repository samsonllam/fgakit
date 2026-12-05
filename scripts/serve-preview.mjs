// Serve the browser preview build (npm run build:preview) the way GitHub Pages does: static files only, at
// /fgakit/demo/. playwright.preview.config.ts starts it.
//   node scripts/serve-preview.mjs [port]
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";

const root = resolve("preview/out");
const base = "/fgakit/demo/";
const port = Number(process.argv[2] ?? 3200);
const types = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".txt": "text/plain; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".ico": "image/x-icon",
};
if (!existsSync(join(root, "index.html"))) {
  console.error("No browser preview build in preview/out. Run npm run build:preview first.");
  process.exit(1);
}

function file(pathname) {
  let path;
  try {
    path = resolve(root, decodeURIComponent(pathname.slice(base.length)));
  } catch {
    return null;
  }
  if (path !== root && !path.startsWith(root + sep)) return null;
  for (const candidate of [path, join(path, "index.html"), `${path}.html`]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

createServer((request, response) => {
  const { pathname } = new URL(request.url ?? "/", "http://localhost");
  if (pathname === base.slice(0, -1)) return response.writeHead(301, { location: base }).end();
  const found = pathname.startsWith(base) ? file(pathname) : null;
  if (!found) return response.writeHead(404, { "content-type": types[".txt"] }).end("Not found");
  response.writeHead(200, { "content-type": types[extname(found)] ?? "application/octet-stream" });
  createReadStream(found).pipe(response);
}).listen(port, "127.0.0.1", () => console.log(`Serving preview/out at http://127.0.0.1:${port}${base}`));

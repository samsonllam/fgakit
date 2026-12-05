// The browser preview: Mini Drive as a static export for GitHub Pages at /fgakit/demo/. It is its own Next
// project so it builds in preview/.next, leaves out the server demo's API route, and never touches its build.
import { fileURLToPath } from "node:url";
import demo from "../next.config.mjs";

/** @type {import("next").NextConfig} */
const config = {
  turbopack: { ...demo.turbopack, root: fileURLToPath(new URL("..", import.meta.url)) },
  output: "export",
  basePath: "/fgakit/demo",
  trailingSlash: true,
};

export default config;

"use client";

import { createBrowserDemo } from "../../src/browser-demo.ts";
import { MiniDrive } from "../../app/mini-drive";

const fetcher = createBrowserDemo();

export default function Preview() {
  return <MiniDrive fetcher={fetcher} preview />;
}

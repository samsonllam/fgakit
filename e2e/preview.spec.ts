import { expect, test } from "@playwright/test";

// Only playwright.preview.config.ts runs this file. It also runs mini-drive.spec.ts against the preview.

test("the preview says what it is on every view", async ({ page }) => {
  await page.goto("./");
  await expect(page).toHaveTitle("Mini Drive browser preview — fgakit");
  const notice = page.getByRole("complementary", { name: "About this preview" });
  await expect(notice).toHaveText("Browser preview. This page runs fgakit’s share handler in your browser with an " +
    "in-memory engine in place of OpenFGA. Nothing you do here leaves this tab. Run the real demo with OpenFGA");
  await expect(notice.getByRole("link", { name: "Run the real demo with OpenFGA" }))
    .toHaveAttribute("href", "https://github.com/samsonllam/fgakit#run-mini-drive");
  await expect(page.getByText("Browser preview · simulated engine")).toBeVisible();

  await page.getByRole("button", { name: "Alice", exact: true }).click();
  await page.getByRole("button", { name: "Share Marketing" }).click();
  await expect(page.getByRole("dialog", { name: "Share Marketing" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(notice).toBeVisible();
});

test("a share flow sends no requests once the page has loaded", async ({ page, baseURL }) => {
  const requests: string[] = [];
  page.on("request", (request) => requests.push(`${request.method()} ${request.url()}`));
  await page.goto("./", { waitUntil: "networkidle" });
  // Loading fetches the page's own static files, and nothing else.
  const site = new URL(baseURL!);
  expect(requests.length).toBeGreaterThan(0);
  expect(requests.filter((request) => !request.startsWith(`GET ${site.origin}${site.pathname}`))).toEqual([]);
  const loaded = requests.length;

  await page.getByRole("button", { name: "Bob", exact: true }).click();
  await expect(page.getByText("Locked. Share Marketing as Alice to give Bob access.")).toBeVisible();
  await page.getByRole("button", { name: "Alice", exact: true }).click();
  await page.getByRole("button", { name: "Share Marketing" }).click();
  const dialog = page.getByRole("dialog", { name: "Share Marketing" });
  await dialog.getByRole("combobox", { name: "Add people, groups or agents" }).fill("Bob");
  await dialog.getByRole("option", { name: "Bob" }).click();
  await dialog.getByRole("button", { name: "Share", exact: true }).click();
  await expect(dialog.getByText("Shared with Bob.")).toBeVisible();
  await dialog.getByRole("combobox", { name: "Change Bob’s Viewer role" }).selectOption("editor");
  await expect(dialog.getByText("Bob is now Editor.")).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Why? Bob’s editor access" }).click();
  await expect(page.getByRole("list", { name: "Access path 1" }).getByRole("listitem")).toHaveText([
    "editor granted on Marketing", "editor on Launch brief via parent",
  ]);
  await page.getByRole("button", { name: "Bob", exact: true }).click();
  await expect(page.getByText("Lead with the customer story.")).toBeVisible();
  await page.getByRole("button", { name: "Reset demo" }).click();
  await expect(page.getByText("Demo reset. Choose Alice or Bob to start again.")).toBeVisible();

  expect(requests.slice(loaded)).toEqual([]);
});

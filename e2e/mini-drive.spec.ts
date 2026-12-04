import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

async function searchFor(page: Page, name: string, query = name) {
  await page.getByLabel("Find a person").fill(query);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByRole("option", { name })).toBeAttached();
  await page.getByLabel("Share with").selectOption({ label: name });
}

async function frame(page: Page, name: string) {
  const dir = test.info().project.name === "chromium" && process.env.FGAKIT_DEMO_FRAMES;
  if (dir) await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
}

test("Alice can grant and revoke inherited access in Mini Drive", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Bob", exact: true }).click();
  await expect(page.getByText("Locked. Share Marketing as Alice to give Bob access.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Share Marketing" })).toHaveCount(0);
  await frame(page, "01-locked");

  await page.getByRole("button", { name: "Alice", exact: true }).click();
  await page.getByRole("button", { name: "Share Marketing" }).click();
  const dialog = page.getByRole("dialog", { name: "Share Marketing" });
  await expect(dialog).toBeVisible();
  await searchFor(page, "Bob");
  await dialog.getByLabel("Role").selectOption("viewer");
  await frame(page, "02-share");
  await dialog.getByRole("button", { name: "Grant access" }).click();
  await expect(dialog.getByText("Shared with Bob.")).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(page.getByText("viewer · via folder: Marketing")).toBeVisible();
  await frame(page, "03-inherited");

  await page.getByRole("button", { name: "Bob", exact: true }).click();
  await expect(page.getByText("Lead with the customer story.")).toBeVisible();
  await frame(page, "04-readable");
  await page.getByRole("button", { name: "Alice", exact: true }).click();

  await page.getByRole("button", { name: "Manage Marketing" }).click();
  await dialog.getByRole("button", { name: "Remove Bob’s viewer access" }).click();
  await expect(dialog.getByText("Removed Bob’s viewer access.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "Bob", exact: true }).click();
  await expect(page.getByText("Locked. Share Marketing as Alice to give Bob access.")).toBeVisible();
  await frame(page, "05-revoked");
});

test("the sharing dialog shows why the last owner cannot be removed", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Alice", exact: true }).click();
  await page.getByRole("button", { name: "Share Studio" }).click();
  const dialog = page.getByRole("dialog", { name: "Share Studio" });
  const remove = dialog.getByRole("button", { name: "Remove Alice’s owner access" });
  await remove.click();
  await expect(dialog.getByRole("alert")).toHaveText("Keep at least one owner.");
  await expect(remove).toBeVisible();
});

test("the dialog is keyboard operable, restores focus, and fits the viewport", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Alice", exact: true }).click();
  const trigger = page.getByRole("button", { name: "Share Marketing" });
  await trigger.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Share Marketing" });
  await expect(dialog.getByLabel("Find a person")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Search", exact: true })).toBeFocused();
  const bounds = await dialog.boundingBox();
  const viewport = page.viewportSize();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport!.width);
  expect(bounds!.height).toBeLessThanOrEqual(viewport!.height);

  if (test.info().project.name === "chromium") {
    const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(result.violations).toEqual([]);
  }

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("visitors have independent sharing state and can reset their demo", async ({ page, browser, baseURL }) => {
  const visitor = await browser.newPage({ baseURL });
  try {
    await page.goto("/");
    await page.getByRole("button", { name: "Alice", exact: true }).click();
    await page.getByRole("button", { name: "Share Marketing" }).click();
    await searchFor(page, "Bob");
    await page.getByRole("button", { name: "Grant access" }).click();
    await expect(page.getByText("Shared with Bob.")).toBeVisible();
    await page.getByRole("button", { name: "Close" }).click();

    await visitor.goto("/");
    await visitor.getByRole("button", { name: "Bob", exact: true }).click();
    await expect(visitor.getByText("Locked. Share Marketing as Alice to give Bob access.")).toBeVisible();

    await page.getByRole("button", { name: "Bob", exact: true }).click();
    await expect(page.getByText("Lead with the customer story.")).toBeVisible();
    await page.getByRole("button", { name: "Reset demo" }).click();
    await expect(page.getByText("Demo reset. Choose Alice or Bob to start again.")).toBeVisible();
    await page.getByRole("button", { name: "Bob", exact: true }).click();
    await expect(page.getByText("Locked. Share Marketing as Alice to give Bob access.")).toBeVisible();
  } finally {
    await visitor.close();
  }
});

test("Alice can see why Bob has inherited access and share with an AI agent", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Alice", exact: true }).click();
  await page.getByRole("button", { name: "Share Studio" }).click();
  const studio = page.getByRole("dialog", { name: "Share Studio" });
  await searchFor(page, "Engineering (1 member)", "Engineering");
  await studio.getByRole("button", { name: "Grant access" }).click();
  await expect(studio.getByText("Shared with Engineering.")).toBeVisible();
  await studio.getByRole("button", { name: "Close" }).click();

  const whyBob = page.getByRole("button", { name: "Why? Bob’s viewer access" });
  await whyBob.focus();
  await page.keyboard.press("Enter");
  await expect(whyBob).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("heading", { name: "Why Bob has viewer access" })).toBeVisible();
  const steps = page.getByRole("list", { name: "Access path 1" }).getByRole("listitem");
  await expect(steps).toHaveText([
    "Member of Engineering", "viewer granted on Studio",
    "viewer on Marketing via parent", "viewer on Launch brief via parent",
  ]);
  if (test.info().project.name === "chromium") {
    const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(result.violations).toEqual([]);
  }
  await page.keyboard.press("Enter");
  await expect(whyBob).toBeFocused();
  await expect(page.getByRole("list", { name: "Access path 1" })).toHaveCount(0);

  await page.getByRole("button", { name: "Share Marketing" }).click();
  const marketing = page.getByRole("dialog", { name: "Share Marketing" });
  await searchFor(page, "Brief Assistant · AI agent", "Brief Assistant");
  await marketing.getByRole("button", { name: "Grant access" }).click();
  await expect(marketing.getByText("Shared with Brief Assistant.")).toBeVisible();
  await marketing.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Brief Assistant", exact: true }).click();
  await expect(page.getByText("Lead with the customer story.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Why\?/ })).toHaveCount(0);
});

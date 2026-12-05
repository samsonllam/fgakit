import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

const locked = "Locked. Share Marketing as Alice to give Bob access.";
const content = "Lead with the customer story.";

function search(dialog: Locator) {
  return dialog.getByRole("combobox", { name: "Add people, groups or agents" });
}

/** Type into the search, then pick a suggestion. */
async function pick(dialog: Locator, option: string, query = option) {
  await search(dialog).fill(query);
  await dialog.getByRole("option", { name: option }).click();
  await expect(search(dialog)).toHaveValue(query);
}

/** Write a captioned README frame from the Chromium run when FGAKIT_DEMO_FRAMES is set. */
async function frame(page: Page, name: string, caption: string) {
  const dir = test.info().project.name === "chromium" && process.env.FGAKIT_DEMO_FRAMES;
  if (!dir) return;
  // Pad the page so every frame can scroll Mini Drive to the same place.
  await page.evaluate(() => { document.body.style.paddingBottom = "100vh"; });
  await page.locator('section[aria-label="Mini Drive"]').evaluate((element) => element.scrollIntoView({ block: "start" }));
  await page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));
  await page.evaluate((text) => {
    const label = document.createElement("div");
    label.id = "frame-caption";
    label.textContent = text;
    label.style.cssText = "position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:2147483647;" +
      "padding:9px 16px;border-radius:999px;background:#0f172a;color:#fff;font:600 16px/1.3 system-ui,sans-serif;" +
      "white-space:nowrap";
    document.body.append(label);
  }, caption);
  await page.mouse.move(0, 0);
  await page.screenshot({ path: `${dir}/${name}.png` });
  await page.evaluate(() => {
    document.getElementById("frame-caption")?.remove();
    document.body.style.paddingBottom = "";
  });
}

/** Desktop Chromium, for the server demo and the browser preview alike. */
function chromium() {
  return test.info().project.use.defaultBrowserType === "chromium";
}

async function scan(page: Page) {
  if (!chromium()) return;
  // Scan the settled UI, not a frame of the dialog's fade-in.
  await page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(result.violations).toEqual([]);
}

test("Alice shares a folder, changes the role in place, and revokes inherited access", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Bob", exact: true }).click();
  await expect(page.getByText(locked)).toBeVisible();
  await expect(page.getByRole("button", { name: "Share Marketing" })).toHaveCount(0);
  await frame(page, "01-locked", "Bob can’t open Launch brief yet");

  await page.getByRole("button", { name: "Alice", exact: true }).click();
  await page.getByRole("button", { name: "Share Marketing" }).click();
  const dialog = page.getByRole("dialog", { name: "Share Marketing" });
  await expect(dialog).toBeVisible();
  await search(dialog).fill("b");
  await expect(dialog.getByRole("option", { name: "Bob" })).toBeVisible();
  await expect(dialog.getByRole("option", { name: "Brief Assistant AI agent" })).toBeVisible();
  await frame(page, "02-search", "Alice shares the Marketing folder: search as you type");
  await dialog.getByRole("option", { name: "Bob" }).click();
  await dialog.getByRole("combobox", { name: "Role for new access" }).selectOption("viewer");
  await dialog.getByRole("button", { name: "Share", exact: true }).click();
  await expect(dialog.getByText("Shared with Bob.")).toBeVisible();
  await expect(dialog.getByRole("combobox", { name: "Change Bob’s Viewer role" })).toHaveValue("viewer");
  // Mini Drive's OpenFGA and adapter agree on the ListUsers limits, so its access lists are complete.
  await expect(dialog.getByText("Results may be incomplete.")).toHaveCount(0);
  await frame(page, "03-shared", "Bob gets Viewer access to the folder");

  await dialog.getByRole("combobox", { name: "Change Bob’s Viewer role" }).selectOption("editor");
  await expect(dialog.getByText("Bob is now Editor.")).toBeVisible();
  await expect(dialog.getByRole("combobox", { name: "Change Bob’s Editor role" })).toHaveValue("editor");
  await frame(page, "04-role-changed", "Change his role in place");
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
  const bobRow = page.getByRole("region", { name: "Who can access Launch brief" }).getByRole("listitem")
    .filter({ hasText: "Bob" }).filter({ hasText: "Via folder: Marketing" });
  await expect(bobRow).toContainText("Editor");
  await expect(page.getByText("Results may be incomplete.")).toHaveCount(0);
  await page.getByRole("button", { name: "Why? Bob’s editor access" }).click();
  await expect(page.getByRole("list", { name: "Access path 1" }).getByRole("listitem")).toHaveText([
    "editor granted on Marketing", "editor on Launch brief via parent",
  ]);
  await frame(page, "05-why", "Why can Bob edit the brief? Through Marketing");

  await page.getByRole("button", { name: "Bob", exact: true }).click();
  await expect(page.getByText(content)).toBeVisible();
  await frame(page, "06-readable", "Bob opens the brief");
  await page.getByRole("button", { name: "Alice", exact: true }).click();

  await page.getByRole("button", { name: "Manage Marketing" }).click();
  await dialog.getByRole("button", { name: "Remove Bob’s editor access" }).click();
  await expect(dialog.getByText("Removed Bob’s editor access.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "Bob", exact: true }).click();
  await expect(page.getByText(locked)).toBeVisible();
  await frame(page, "07-revoked", "Remove the folder grant and it locks again");
});

test("the last owner can be neither removed nor demoted", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Alice", exact: true }).click();
  await page.getByRole("button", { name: "Share Studio" }).click();
  const dialog = page.getByRole("dialog", { name: "Share Studio" });
  const remove = dialog.getByRole("button", { name: "Remove Alice’s owner access" });
  await remove.click();
  await expect(dialog.getByRole("alert")).toHaveText("Keep at least one owner.");
  await expect(remove).toBeVisible();

  const role = dialog.getByRole("combobox", { name: "Change Alice’s Owner role" });
  await role.selectOption("viewer");
  await expect(dialog.getByRole("alert")).toHaveText("Keep at least one owner.");
  await expect(role).toHaveValue("owner");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Share Studio" })).toBeVisible();
});

test("a role change keeps the row and its focus in place", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Alice", exact: true }).click();
  await page.getByRole("button", { name: "Share Marketing" }).click();
  const dialog = page.getByRole("dialog", { name: "Share Marketing" });
  await pick(dialog, "Bob");
  await dialog.getByRole("button", { name: "Share", exact: true }).click();
  await expect(dialog.getByText("Shared with Bob.")).toBeVisible();
  await expect(search(dialog)).toBeFocused();
  await expect(search(dialog)).toHaveValue("");

  const role = dialog.getByRole("combobox", { name: "Change Bob’s Viewer role" });
  await role.focus();
  await role.selectOption("owner");
  await expect(dialog.getByText("Bob is now Owner.")).toBeVisible();
  await expect(dialog.getByRole("combobox", { name: "Change Bob’s Owner role" })).toBeFocused();
  await dialog.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Bob", exact: true }).click();
  await expect(page.getByText(content)).toBeVisible();
  await expect(page.getByRole("button", { name: "Share Marketing" })).toBeVisible();
});

test("the dialog is keyboard operable, restores focus, and fits the viewport", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Alice", exact: true }).click();
  const trigger = page.getByRole("button", { name: "Share Marketing" });
  await trigger.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Share Marketing" });
  const input = search(dialog);
  await expect(input).toBeFocused();
  const bounds = await dialog.boundingBox();
  const viewport = page.viewportSize();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport!.width);
  expect(bounds!.height).toBeLessThanOrEqual(viewport!.height);

  await page.keyboard.type("br");
  await expect(dialog.getByRole("option", { name: "Brief Assistant AI agent" })).toBeVisible();
  await expect(input).toHaveAttribute("aria-expanded", "true");
  await scan(page);
  await page.keyboard.press("Escape");
  await expect(dialog.getByRole("listbox")).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(input).toHaveAttribute("aria-activedescendant", /-list-0$/);
  await page.keyboard.press("Enter");
  await expect(input).toHaveValue("Brief Assistant");
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("combobox", { name: "Role for new access" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Share", exact: true })).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();

  if (chromium()) {
    await page.getByRole("button", { name: "Dark theme" }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await trigger.click();
    await expect(dialog).toBeVisible();
    await scan(page);
  }
});

test("visitors have independent sharing state and can reset their demo", async ({ page, browser, baseURL }) => {
  const visitor = await browser.newPage({ baseURL });
  try {
    await page.goto("./");
    await page.getByRole("button", { name: "Alice", exact: true }).click();
    await page.getByRole("button", { name: "Share Marketing" }).click();
    const dialog = page.getByRole("dialog", { name: "Share Marketing" });
    await pick(dialog, "Bob");
    await dialog.getByRole("button", { name: "Share", exact: true }).click();
    await expect(dialog.getByText("Shared with Bob.")).toBeVisible();
    await dialog.getByRole("button", { name: "Close" }).click();

    await visitor.goto("./");
    await visitor.getByRole("button", { name: "Bob", exact: true }).click();
    await expect(visitor.getByText(locked)).toBeVisible();

    await page.getByRole("button", { name: "Bob", exact: true }).click();
    await expect(page.getByText(content)).toBeVisible();
    await page.getByRole("button", { name: "Reset demo" }).click();
    await expect(page.getByText("Demo reset. Choose Alice or Bob to start again.")).toBeVisible();
    await page.getByRole("button", { name: "Bob", exact: true }).click();
    await expect(page.getByText(locked)).toBeVisible();
  } finally {
    await visitor.close();
  }
});

test("Alice can see why Bob has inherited access and share with an AI agent", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Alice", exact: true }).click();
  await page.getByRole("button", { name: "Share Studio" }).click();
  const studio = page.getByRole("dialog", { name: "Share Studio" });
  await pick(studio, "Engineering Group · 1 member", "Engineering");
  await studio.getByRole("button", { name: "Share", exact: true }).click();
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
  await scan(page);
  await page.keyboard.press("Enter");
  await expect(whyBob).toBeFocused();
  await expect(page.getByRole("list", { name: "Access path 1" })).toHaveCount(0);

  await page.getByRole("button", { name: "Share Marketing" }).click();
  const marketing = page.getByRole("dialog", { name: "Share Marketing" });
  await pick(marketing, "Brief Assistant AI agent", "Brief Assistant");
  await marketing.getByRole("button", { name: "Share", exact: true }).click();
  await expect(marketing.getByText("Shared with Brief Assistant.")).toBeVisible();
  await expect(marketing.getByRole("listitem").filter({ hasText: "Brief Assistant" })).toContainText("AI agent");
  await marketing.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Brief Assistant", exact: true }).click();
  await expect(page.getByText(content)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Why\?/ })).toHaveCount(0);
});

test("the dialog copies the resource link", async ({ page, context, browserName }) => {
  test.skip(browserName !== "chromium", "Clipboard permissions are granted only in Chromium");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("./");
  await page.getByRole("button", { name: "Alice", exact: true }).click();
  await page.getByRole("button", { name: "Share Marketing" }).click();
  const dialog = page.getByRole("dialog", { name: "Share Marketing" });
  await dialog.getByRole("button", { name: "Copy link" }).click();
  await expect(dialog.getByText("Link copied.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/#folder-marketing$/);
});

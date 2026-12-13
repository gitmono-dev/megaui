import { expect, type Locator } from "@playwright/test";

export async function checkComposerCommands(editor: Locator) {
  const page = editor.page();
  await editor.evaluate((element) => element.scrollIntoView({ block: "end" }));
  await editor.click();
  await page.keyboard.type("/");
  const panel = page.locator('[data-mega-content="quick-command-panel"]');
  const list = panel.locator('[data-mega-content="quick-command-menu"]');
  const options = list.getByRole("option");
  const selected = list.locator('[aria-selected="true"]');
  await expect(panel).toHaveAttribute("data-placement", "above");
  await expect(panel).toBeInViewport({ ratio: 1 });
  const caret = await editor.evaluate(() => window.getSelection()!.getRangeAt(0).getBoundingClientRect().top);
  const bounds = (await panel.boundingBox())!;
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(caret);
  await expect(options.first()).toHaveAttribute("aria-selected", "true");
  expect(await list.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
  await expect(options.nth(5)).toBeInViewport({ ratio: 1 });
  await expect(options.nth(6)).not.toBeInViewport();
  const arrows = panel.getByRole("button");
  await expect(arrows).toHaveCount(2);
  await arrows.first().click();
  await expect(options.last()).toHaveAttribute("aria-selected", "true");
  await expect(selected).toBeInViewport({ ratio: 1 });
  await arrows.last().click();
  await expect(options.first()).toHaveAttribute("aria-selected", "true");
  await expect(editor).toBeFocused();
  for (let index = 0; index < 6; index++) await page.keyboard.press("ArrowDown");
  await expect(options.nth(6)).toHaveAttribute("aria-selected", "true");
  await expect(selected).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("ArrowUp");
  await expect(options.nth(5)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(panel).toHaveCount(0);
  await expect(editor.locator('[data-mega-block="h1"]')).toHaveCount(1);
}

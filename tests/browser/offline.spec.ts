import { test, expect } from "@playwright/test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const bundle = resolve("dist/index.html");

test("OFFLINE-01 · the downloaded HTML starts without network access", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (/^https?:/.test(request.url())) requests.push(request.url());
  });
  await page.context().setOffline(true);
  await page.goto(pathToFileURL(bundle).href);
  await expect(page.getByRole("button", { name: "Старая штольня" })).toBeVisible();
  await page.getByRole("button", { name: "Управление" }).click();
  await expect(page.getByRole("button", { name: "Начать заново" })).toBeVisible();
  expect(requests).toEqual([]);
});

test("SAVE-01 · reloading restores the same mine floor and its seed", async ({ page }) => {
  // A stable origin for localStorage, with only the release HTML available.
  const url = "http://game.test/";
  await page.route("**/*", (route) =>
    route.request().url() === url
      ? route.fulfill({ path: bundle, contentType: "text/html; charset=utf-8" })
      : route.abort(),
  );
  await page.goto(url);
  await page.getByRole("button", { name: "Старая штольня" }).click();
  const descend = page.getByRole("button", { name: "Спуститься на этаж 1" });
  await expect(descend).toBeVisible({ timeout: 15_000 });
  await descend.click();
  const floor = page.locator("#place");
  const seed = page.getByText(/^Seed \d+ ·/);
  await expect(floor).toHaveText("Штольня · этаж 1");
  await expect(seed).toBeVisible();
  const label = await seed.innerText();
  await page.reload();
  await expect(floor).toHaveText("Штольня · этаж 1");
  await expect(seed).toHaveText(label);
  await expect(page.getByRole("button", { name: "Наверх", exact: true })).toBeVisible();
});

test.afterEach(async ({ page }) => {
  expect((await page.pageErrors()).map((error) => error.message)).toEqual([]);
});

test("SAVE-02 · blocked storage shows a warning and leaves the game playable", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() { throw new DOMException("Storage blocked", "SecurityError"); },
    });
  });
  await page.goto(pathToFileURL(bundle).href);
  await page.getByRole("button", { name: "Старая штольня" }).click();
  await expect(page.locator("#place")).toHaveText("Старая штольня", { timeout: 15_000 });
  await expect(page.locator("#latest")).toContainText("Не удалось записать прогресс");
  await page.getByRole("button", { name: "Спуститься на этаж 1" }).click();
  await expect(page.locator("#place")).toHaveText("Штольня · этаж 1");
});

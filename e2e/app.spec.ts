import { expect, test } from "@playwright/test";

const CONCORDIA_PRESET_NAMES = [
  "Maya Lin",
  "Arthur Pendelton",
  "Priya Nair",
  "Sam Rivera",
] as const;

const REASONING_TABS = ["Full CoT", "Concordia", "Telemetry"] as const;

test.describe("Demo Store Traps (/demo-store)", () => {
  test("displays newsletter modal, dismisses it, triggers coupon 500 trap, and completes checkout", async ({
    page,
  }) => {
    await page.goto("/demo-store");

    await expect(
      page.getByRole("heading", { name: /CloudBean Specialty Coffee Roasters/i })
    ).toBeVisible();

    const newsletterClose = page.getByTestId("newsletter-close");
    await expect(newsletterClose).toBeVisible();
    await newsletterClose.click();
    await expect(newsletterClose).toBeHidden();

    const applyBtn = page.getByTestId("apply-promo-btn");
    await expect(applyBtn).toHaveText("Apply");

    const [couponResponse, consoleError] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().includes("/api/demo-store/coupon") &&
          response.request().method() === "POST"
      ),
      page.waitForEvent("console", (msg) => msg.type() === "error"),
      applyBtn.click(),
    ]);

    expect(couponResponse.status()).toBe(500);
    expect(consoleError.type()).toBe("error");
    expect(consoleError.text().length).toBeGreaterThan(0);

    await page.getByTestId("checkout-btn").click();
    await expect(
      page.getByRole("heading", { name: "Order Confirmed #CB-4092" })
    ).toBeVisible();
  });
});

test.describe("Studio UI (/)", () => {
  test("loads without errors, loads demo store URL, opens persona presets, and interacts with mode & reasoning controls", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];

    page.on("pageerror", (error) => {
      pageErrors.push(error.message);
    });
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });

    await page.goto("/");
    await page.waitForLoadState("domcontentloaded");

    // 1. Zero uncaught page errors or console errors on initial load
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);

    // 2. Clicking "Load Demo Store" populates the target URL input with /demo-store
    const loadDemoStoreBtn = page.getByRole("button", {
      name: /load demo store/i,
    });
    await expect(loadDemoStoreBtn).toBeVisible();
    await loadDemoStoreBtn.click();

    const targetUrlInput = page
      .getByRole("textbox", { name: /target url|url/i })
      .or(page.getByPlaceholder(/https?:\/\/|demo-store|url/i))
      .first();
    await expect(targetUrlInput).toBeVisible();
    await expect(targetUrlInput).toHaveValue(/\/demo-store/);

    // 3. Browser viewport defaults to Desktop (1440x900) and switches cleanly to Mobile (390x844)
    const deviceGroup = page.getByRole("group", { name: /browser viewport mode/i });
    await expect(deviceGroup).toBeVisible();
    await expect(page.getByText("1440x900").first()).toBeVisible();

    await deviceGroup.getByRole("button", { name: /mobile/i }).click();
    await expect(page.getByText("390x844").first()).toBeVisible();

    await deviceGroup.getByRole("button", { name: /desktop/i }).click();
    await expect(page.getByText("1440x900").first()).toBeVisible();

    // 4. Story / Fast mode toggle is present and interactive
    const storyControl = page
      .getByRole("button", { name: /story/i })
      .or(page.getByRole("radio", { name: /story/i }))
      .or(page.getByRole("tab", { name: /story/i }))
      .or(page.getByRole("switch", { name: /story|fast/i }))
      .first();
    const fastControl = page
      .getByRole("button", { name: /fast/i })
      .or(page.getByRole("radio", { name: /fast/i }))
      .or(page.getByRole("tab", { name: /fast/i }))
      .or(page.getByRole("switch", { name: /story|fast/i }))
      .first();

    await expect(storyControl.or(fastControl).first()).toBeVisible();
    if (await fastControl.isVisible()) {
      await fastControl.click();
    }
    if (await storyControl.isVisible()) {
      await storyControl.click();
    }

    // 4. Reasoning Side Panel tabs (Full CoT, Concordia, Telemetry) are present and interactive
    for (const tabName of REASONING_TABS) {
      const tab = page
        .getByRole("tab", { name: new RegExp(tabName, "i") })
        .or(page.getByRole("button", { name: new RegExp(tabName, "i") }))
        .first();
      await expect(tab).toBeVisible();
      await tab.click();
      await expect(tab).toBeEnabled();
    }

    // 6. Opening the persona selector modal displays all 4 Concordia presets
    const personaSelectorBtn = page
      .getByRole("button", {
        name: /^personas\b|select persona|choose persona|change persona/i,
      })
      .first();
    await expect(personaSelectorBtn).toBeVisible();
    await personaSelectorBtn.click();

    for (const presetName of CONCORDIA_PRESET_NAMES) {
      await expect(page.getByText(presetName).first()).toBeVisible();
    }

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("returns 404 when requesting a recorded video for a missing run", async ({
    request,
  }) => {
    const res = await request.get("/api/runs/missing-run/video/maya-commuter");
    expect(res.status()).toBe(404);
  });

  test("warms up headless Chromium via /api/browser/warmup", async ({ request }) => {
    const postRes = await request.post("/api/browser/warmup", {
      data: { targetUrl: "http://127.0.0.1:3100/demo-store" },
    });
    expect(postRes.status()).toBe(200);
    const postBody = (await postRes.json()) as {
      status?: string;
      warmedAt?: string;
    };
    expect(postBody.status).toBe("warm");
    expect(typeof postBody.warmedAt).toBe("string");

    const getRes = await request.get("/api/browser/warmup");
    expect(getRes.status()).toBe(200);
    const getBody = (await getRes.json()) as { status?: string };
    expect(getBody.status).toBe("warm");
  });

  test("returns 404 when requesting a live debrief session for a missing run", async ({
    request,
  }) => {
    const res = await request.post("/api/runs/missing-run/debrief/session", {
      data: { personaId: "maya-commuter" },
    });
    expect(res.status()).toBe(404);
  });
});

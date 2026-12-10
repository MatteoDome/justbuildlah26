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

test.describe("Landing Page & Dual Theme (/)", () => {
  test("renders editorial landing page, interactive specimen, and toggles Paper Lab / Obsidian Booth themes", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    page.on("pageerror", (e) => pageErrors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") consoleErrors.push(m.text());
    });

    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: /Watch real user friction/i })
    ).toBeVisible();

    // Default theme is paper
    await expect(page.locator("html")).toHaveAttribute("data-theme", "paper");

    // Toggle to Obsidian Booth (Theme 3) and back to Paper Lab (Theme 1)
    await page.getByRole("button", { name: /Obsidian Booth/i }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "booth");

    await page.getByRole("button", { name: /Paper Lab/i }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "paper");

    // Interactive $0 specimen allows switching personas and stepping
    await page.getByRole("button", { name: /Arthur Pendelton/i }).click();
    await expect(page.getByText(/practically invisible|recurring charge/i)).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});

test.describe("Studio UI (/studio)", () => {
  test("loads without errors, loads demo store URL, opens persona presets, and interacts with mode, staging auth & reasoning controls", async ({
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

    await page.goto("/studio");
    await page.waitForLoadState("domcontentloaded");

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);

    // 1. Clicking "Load Demo Store" populates the target URL input with /demo-store
    const loadDemoStoreBtn = page.getByRole("button", {
      name: /load demo store/i,
    });
    await expect(loadDemoStoreBtn).toBeVisible();
    await loadDemoStoreBtn.click();

    const targetUrlInput = page.getByRole("textbox", { name: /target url/i });
    await expect(targetUrlInput).toBeVisible();
    await expect(targetUrlInput).toHaveValue(/\/demo-store/);

    // 2. Viewport toggles Desktop (1440x900) <-> Mobile (390x844)
    const deviceGroup = page.getByRole("group", { name: /browser viewport mode/i });
    await expect(deviceGroup).toBeVisible();
    await expect(page.getByText("1440x900").first()).toBeVisible();

    await deviceGroup.getByRole("button", { name: /mobile/i }).click();
    await expect(page.getByText("390x844").first()).toBeVisible();

    await deviceGroup.getByRole("button", { name: /desktop/i }).click();
    await expect(page.getByText("1440x900").first()).toBeVisible();

    // 3. Story / Fast mode toggle
    await page.getByRole("button", { name: /fast mode/i }).click();
    await page.getByRole("button", { name: /story mode/i }).click();

    // 4. Staging Auth drawer expands cleanly
    await page.getByRole("button", { name: /staging auth/i }).click();
    await expect(page.getByText(/Custom HTTP Headers/i)).toBeVisible();

    // 5. Reasoning Side Panel tabs (Full CoT, Concordia, Telemetry)
    for (const tabName of REASONING_TABS) {
      const tab = page.getByRole("button", { name: new RegExp(tabName, "i") }).first();
      await expect(tab).toBeVisible();
      await tab.click();
    }

    // 6. Opening persona selector modal displays all 4 Concordia presets
    const personaSelectorBtn = page
      .getByRole("button", { name: /^personas\b/i })
      .first();
    await personaSelectorBtn.click();

    for (const presetName of CONCORDIA_PRESET_NAMES) {
      await expect(page.getByText(presetName).first()).toBeVisible();
    }

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});

test.describe("Persona Library, Suites & Dossiers", () => {
  test("supports persistent persona CRUD, suite creation, and showcase dossier/share/compare without login", async ({
    page,
  }) => {
    // Create and persist a custom persona on /personas
    await page.goto("/personas");
    await page.getByLabel("Name", { exact: true }).fill("E2E Mobile Shopper");
    await page.getByLabel("Role", { exact: true }).fill("QA Auditor");
    await page.getByLabel("Backstory", { exact: true }).fill("Testing checkout on 390px phone.");
    await page.getByRole("button", { name: /Save Persona to Library/i }).click();
    await expect(page.getByText(/Saved "E2E Mobile Shopper"/i)).toBeVisible();

    await page.reload();
    await expect(page.getByText("E2E Mobile Shopper").first()).toBeVisible();

    // Create a suite on /suites
    await page.goto("/suites");
    await page.getByPlaceholder(/Suite Name/i).fill("CloudBean Nightly");
    await page.getByPlaceholder(/https:\/\/staging/i).fill("https://example.com/checkout");
    await page.getByPlaceholder(/User goal/i).fill("Verify checkout works end-to-end.");
    await page.getByRole("button", { name: /Save Suite/i }).click();
    await expect(page.getByText("CloudBean Nightly")).toBeVisible();

    // Runs history, Showcase dossier, Share link, and Compare diff
    await page.goto("/runs");
    await expect(page.getByText("SHOWCASE").first()).toBeVisible();

    await page.goto("/runs/showcase-cloudbean-v1");
    await expect(page.getByText(/UX Health Score/i)).toBeVisible();
    await expect(page.getByText(/Prioritized Root-Cause Findings/i)).toBeVisible();

    await page.goto("/share/cloudbean-demo");
    await expect(page.getByText(/Shared Report Dossier/i)).toBeVisible();

    await page.goto("/runs/compare?base=showcase-cloudbean-v1&target=showcase-cloudbean-v1");
    await expect(page.getByText(/Run Comparison/i)).toBeVisible();
  });
});

test.describe("Security & API Contracts", () => {
  test("blocks SSRF private/metadata URLs, exposes model status, and handles missing resources", async ({
    request,
  }) => {
    // SSRF blocked with 400
    const ssrfMetadata = await request.post("/api/runs", {
      data: {
        targetUrl: "http://169.254.169.254/latest/meta-data",
        goal: "Read metadata",
        personaIds: ["maya-commuter"],
        maxSteps: 6,
      },
    });
    expect(ssrfMetadata.status()).toBe(400);

    const ssrfLoopback = await request.post("/api/runs", {
      data: {
        targetUrl: "http://127.0.0.1:22/",
        goal: "Probe port",
        personaIds: ["maya-commuter"],
        maxSteps: 6,
      },
    });
    expect(ssrfLoopback.status()).toBe(400);

    const statusRes = await request.get("/api/status");
    expect(statusRes.status()).toBe(200);
    const statusBody = (await statusRes.json()) as {
      agentModel?: string;
      ttsModel?: string;
    };
    expect(statusBody.agentModel).toBe("gemini-4-hydrogen");
    expect(statusBody.ttsModel).toBe("gemini-4-live");

    const missingVideo = await request.get("/api/runs/missing-run/video/maya-commuter");
    expect(missingVideo.status()).toBe(404);

    const missingDebrief = await request.post("/api/runs/missing-run/debrief/session", {
      data: { personaId: "maya-commuter" },
    });
    expect(missingDebrief.status()).toBe(404);

    const postWarm = await request.post("/api/browser/warmup", {
      data: { targetUrl: "http://127.0.0.1:3100/demo-store" },
    });
    expect(postWarm.status()).toBe(200);
    const body = (await postWarm.json()) as { status?: string };
    expect(body.status).toBe("warm");
  });
});

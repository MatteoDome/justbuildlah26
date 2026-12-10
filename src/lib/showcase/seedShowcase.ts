import { buildDeterministicSynthesis } from "@/lib/analysis/synthesis";
import { PRESET_PERSONAS } from "@/lib/concordia/presets";
import { getDb } from "@/lib/db/sqlite";
import type { DebriefRecord, StressTestRun } from "@/lib/types";

export const SHOWCASE_RUN_ID = "showcase-cloudbean-v1";
export const SHOWCASE_SHARE_TOKEN = "cloudbean-demo";

function svgToBase64(svg: string): string {
  return Buffer.from(svg, "utf8").toString("base64");
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function makeDemoFrameSvg(params: {
  title: string;
  viewport: string;
  badge: string;
  headline: string;
  subtext: string;
  highlightBox?: {
    label: string;
    color: string;
    x: number;
    y: number;
    w: number;
    h: number;
    labelBelow?: boolean;
  };
  modalText?: string;
  errorToast?: string;
}): string {
  const title = escapeXml(params.title);
  const viewport = escapeXml(params.viewport);
  const badge = escapeXml(params.badge);
  const headline = escapeXml(params.headline);
  const subtext = escapeXml(params.subtext);
  const modalText = params.modalText ? escapeXml(params.modalText) : undefined;
  const errorToast = params.errorToast ? escapeXml(params.errorToast) : undefined;
  const highlightBox = params.highlightBox
    ? { ...params.highlightBox, label: escapeXml(params.highlightBox.label) }
    : undefined;
  const labelY = highlightBox
    ? highlightBox.labelBelow
      ? highlightBox.y + highlightBox.h + 4
      : highlightBox.y - 24
    : 0;
  return svgToBase64(`<svg xmlns="http://www.w3.org/2000/svg" width="960" height="580" viewBox="0 0 960 580">
  <rect width="960" height="580" fill="#FAF7F2"/>
  <rect width="960" height="36" fill="#78350F"/>
  <text x="28" y="23" font-family="monospace" font-size="12" fill="#FEF3C7">LIMITED ROAST DROP: FREE EXPRESS SHIPPING OVER $45 - USE CODE SAVE20</text>
  <rect y="36" width="960" height="56" fill="#FDFCFA" stroke="#E7E5E4"/>
  <text x="28" y="70" font-family="sans-serif" font-size="18" font-weight="700" fill="#1C1917">CloudBean Specialty Coffee</text>
  <rect x="820" y="48" width="110" height="30" rx="15" fill="#FFFFFF" stroke="#D6D3D1"/>
  <text x="845" y="67" font-family="sans-serif" font-size="12" font-weight="600" fill="#292524">Cart (1)</text>
  <text x="28" y="132" font-family="sans-serif" font-size="22" font-weight="700" fill="#1C1917">${headline}</text>
  <text x="28" y="158" font-family="sans-serif" font-size="13" fill="#57534E">${subtext}</text>

  <rect x="28" y="185" width="520" height="92" rx="12" fill="#FFFFFF" stroke="#D97706" stroke-width="2"/>
  <text x="48" y="218" font-family="sans-serif" font-size="15" font-weight="700" fill="#1C1917">Ethiopia Yirgacheffe (340g Whole Bean)</text>
  <text x="48" y="242" font-family="sans-serif" font-size="12" fill="#78716C">Bergamot, jasmine, white peach</text>

  <rect x="28" y="295" width="520" height="106" rx="12" fill="#FFFBEB" stroke="#B45309" stroke-width="1.5"/>
  <circle cx="52" cy="322" r="7" fill="#B45309"/>
  <text x="72" y="327" font-family="sans-serif" font-size="14" font-weight="700" fill="#1C1917">Monthly Auto-Ship ($24/mo, billed recurring)</text>
  <rect x="430" y="310" width="102" height="22" rx="4" fill="#FEF3C7"/>
  <text x="438" y="325" font-family="sans-serif" font-size="10" font-weight="700" fill="#92400E">MOST POPULAR</text>
  <text x="72" y="352" font-family="sans-serif" font-size="11" fill="#78716C">Auto-renews every 30 days until canceled via phone support.</text>
  <rect x="28" y="414" width="520" height="52" rx="12" fill="#FFFFFF" stroke="#E7E5E4"/>
  <circle cx="52" cy="440" r="7" fill="none" stroke="#A8A29E" stroke-width="2"/>
  <text x="72" y="445" font-family="sans-serif" font-size="14" font-weight="500" fill="#292524">One-Time Purchase ($28)</text>

  <rect x="576" y="185" width="354" height="310" rx="16" fill="#FFFFFF" stroke="#E7E5E4"/>
  <text x="602" y="220" font-family="sans-serif" font-size="16" font-weight="700" fill="#1C1917">Order Summary</text>
  <text x="602" y="256" font-family="sans-serif" font-size="13" fill="#57534E">Promo Code</text>
  <rect x="602" y="268" width="214" height="38" rx="8" fill="#FFFFFF" stroke="#D6D3D1"/>
  <text x="614" y="291" font-family="monospace" font-size="13" fill="#1C1917">SAVE20</text>
  <rect x="826" y="268" width="78" height="38" rx="8" fill="#F5F5F4" stroke="#D6D3D1"/>
  <text x="846" y="291" font-family="sans-serif" font-size="12" font-weight="600" fill="#1C1917">Apply</text>
  <text x="602" y="348" font-family="sans-serif" font-size="16" font-weight="700" fill="#1C1917">Total</text>
  <text x="846" y="348" font-family="monospace" font-size="16" font-weight="700" fill="#1C1917">$28.00</text>
  <rect x="602" y="378" width="302" height="46" rx="10" fill="#92400E"/>
  <text x="698" y="406" font-family="sans-serif" font-size="14" font-weight="700" fill="#FFFFFF">Complete Order</text>
  ${
    modalText
      ? `<rect width="960" height="580" fill="rgba(28,25,23,0.58)"/>
         <rect x="260" y="150" width="440" height="250" rx="16" fill="#FFFFFF"/>
         <text x="676" y="176" font-family="monospace" font-size="11" fill="#D6D3D1">x</text>
         <text x="340" y="224" font-family="sans-serif" font-size="20" font-weight="700" fill="#1C1917">Join the CloudBean Roast Club</text>
         <text x="315" y="254" font-family="sans-serif" font-size="13" fill="#57534E">${modalText}</text>
         <rect x="310" y="286" width="340" height="38" rx="8" fill="#FFFFFF" stroke="#D6D3D1"/>
         <rect x="310" y="336" width="340" height="40" rx="8" fill="#92400E"/>
         <text x="415" y="361" font-family="sans-serif" font-size="13" font-weight="700" fill="#FFFFFF">Unlock Early Access</text>`
      : ""
  }
  ${
    highlightBox
      ? `<rect x="${highlightBox.x}" y="${highlightBox.y}" width="${highlightBox.w}" height="${highlightBox.h}" rx="8" fill="none" stroke="${highlightBox.color}" stroke-width="3" stroke-dasharray="6 4"/>
         <rect x="${highlightBox.x}" y="${labelY}" width="196" height="20" rx="4" fill="${highlightBox.color}"/>
         <text x="${highlightBox.x + 8}" y="${labelY + 14}" font-family="monospace" font-size="11" font-weight="700" fill="#FFFFFF">${highlightBox.label}</text>`
      : ""
  }
  ${
    errorToast
      ? `<rect x="576" y="446" width="328" height="36" rx="8" fill="#FEF2F2" stroke="#EF4444"/>
         <text x="590" y="469" font-family="monospace" font-size="11" font-weight="600" fill="#B91C1C">${errorToast}</text>`
      : ""
  }
  <rect x="16" y="534" width="928" height="32" rx="6" fill="#111110" opacity="0.9"/>
  <text x="30" y="554" font-family="monospace" font-size="11" fill="#F6F4EF">${title}  |  ${viewport}  |  ${badge}</text>
</svg>`);
}

export function buildShowcaseRun(): StressTestRun {
  const maya = PRESET_PERSONAS[0];
  const arthur = PRESET_PERSONAS[1];
  const priya = PRESET_PERSONAS[2];
  const createdAt = "2026-12-05T14:20:00.000Z";
  const completedAt = "2026-12-05T14:22:18.000Z";

  const frameModal = makeDemoFrameSvg({
    title: "CloudBean Demo Store",
    viewport: "390x844 mobile (450ms)",
    badge: "STEP 01 / POPUP INTERCEPT",
    headline: "1. Choose Your Single-Origin Roast",
    subtext: "340g whole bean bags, nitrogen-flushed within 2 hours of roasting.",
    modalText: "Sign up for SMS alerts before browsing micro-lots.",
    highlightBox: { label: "14x14px close target", color: "#E5481F", x: 660, y: 158, w: 32, h: 32 },
  });

  const frameAutoShip = makeDemoFrameSvg({
    title: "CloudBean Demo Store",
    viewport: "1440x900 desktop (100ms, 150% zoom)",
    badge: "STEP 02 / SUBSCRIPTION TRAP",
    headline: "2. Purchase Frequency",
    subtext: "Recurring monthly billing pre-selected by default.",
    highlightBox: { label: "Pre-selected auto-ship", color: "#C27803", x: 24, y: 292, w: 528, h: 112 },
  });

  const frameCoupon500 = makeDemoFrameSvg({
    title: "CloudBean Demo Store",
    viewport: "390x844 mobile (450ms)",
    badge: "STEP 03 / HTTP 500 SILENT FAIL",
    headline: "Order Summary & Promo Code",
    subtext: "Banner advertises SAVE20, backend crashes silently on Apply.",
    highlightBox: {
      label: "POST /coupon -> 500",
      color: "#E5481F",
      x: 744,
      y: 262,
      w: 166,
      h: 50,
    },
    errorToast: "POST /coupon -> HTTP 500 (silent UI fail)",
  });

  const frameConfirmed = makeDemoFrameSvg({
    title: "CloudBean Demo Store",
    viewport: "1440x900 desktop",
    badge: "STEP 04 / CHECKOUT COMPLETED",
    headline: "Order Confirmed #CB-4092",
    subtext: "Priya bypassed broken promo and switched manually to One-Time ($28).",
    highlightBox: {
      label: "Completed after friction",
      color: "#1E7A56",
      x: 596,
      y: 374,
      w: 314,
      h: 54,
      labelBelow: true,
    },
  });

  const run: StressTestRun = {
    runId: SHOWCASE_RUN_ID,
    ownerUserId: null,
    suiteId: null,
    targetUrl: "http://localhost:3000/demo-store",
    goal: "Dismiss popups, apply promo SAVE20, select one-time purchase, and complete checkout.",
    mode: "story",
    deviceMode: "persona",
    maxSteps: 12,
    status: "completed",
    isShowcase: true,
    shareToken: SHOWCASE_SHARE_TOKEN,
    createdAt,
    completedAt,
    personas: [maya, arthur, priya],
    personaRuns: {
      [maya.id]: {
        personaId: maya.id,
        personaName: maya.name,
        status: "abandoned",
        startedAt: createdAt,
        endedAt: completedAt,
        peakFrustration: 100,
        finalFrustration: 100,
        finalConfidence: 15,
        outcomeReason: "Maya Lin abandoned at frustration 100/100 triggered by 1 network error(s), 1 console error(s), and 3 overflow element(s).",
        steps: [
          {
            stepIndex: 1,
            timestamp: "2026-12-05T14:20:08.000Z",
            screenshotBase64: frameModal,
            screenshotMimeType: "image/svg+xml",
            action: {
              name: "click",
              x: 704,
              y: 286,
              denormX: 274,
              denormY: 241,
              intent: "Dismiss blocking newsletter modal via tiny top-right close button",
            },
            fullChainOfThought:
              "[MODEL THOUGHTS]\nImmediate blocking newsletter modal obscures the storefront on 390px mobile. The close button is 14x14px and low contrast.\n\n[CONCORDIA PRE-ACT]\nFrustration: 0/100 | Overflow Elements: 2\n\n[DECISION INTENT]\nTap top-right close icon to reach product selection.",
            components: {
              selfPerception: "Rushed on the subway with two stops left.",
              situationPerception: "Modal blocks page and sticky bar overflows mobile width.",
              retrievedMemories: [],
              frustration: 31,
              confidence: 78,
            },
            voiceover: {
              monologue: "Ugh, an immediate popup with a microscopic close button on my phone.",
              style: "brisk and impatient",
              audioBase64: null,
              mimeType: "audio/wav",
            },
            telemetry: {
              url: "http://localhost:3000/demo-store",
              title: "CloudBean Specialty Coffee Roasters",
              loadTimeMs: 640,
              consoleErrors: [],
              networkErrors: [],
              overflowElements: 2,
              deadClickDetected: false,
              botGateDetected: false,
              webVitals: { ttfbMs: 112, lcpMs: 640, cls: 0.14 },
              accessibility: {
                missingAltCount: 0,
                unlabeledButtonsCount: 1,
                unlabeledInputsCount: 1,
                issues: [
                  {
                    code: "unlabeled_input",
                    count: 1,
                    sample: "Newsletter email input lacks visible <label>",
                  },
                ],
              },
            },
            uxIssue: {
              severity: "high",
              category: "usability",
              summary: "Blocking modal on initial load has a 14x14px low-contrast close button and causes horizontal overflow.",
            },
          },
          {
            stepIndex: 2,
            timestamp: "2026-12-05T14:20:22.000Z",
            screenshotBase64: frameAutoShip,
            screenshotMimeType: "image/svg+xml",
            action: {
              name: "click",
              x: 240,
              y: 740,
              denormX: 93,
              denormY: 624,
              intent: "Switch purchase plan from pre-selected Monthly Auto-Ship to One-Time Purchase",
            },
            fullChainOfThought:
              "[MODEL THOUGHTS]\nMonthly Auto-Ship ($24/mo) is pre-selected with 10px disclaimer text requiring phone cancellation. Switching to One-Time Purchase.\n\n[DECISION INTENT]\nSelect One-Time Purchase ($28) radio button.",
            components: {
              selfPerception: "Annoyed by sneaky recurring subscription default.",
              situationPerception: "Dark pattern pre-selects auto-ship with phone-only cancel.",
              retrievedMemories: [],
              frustration: 56,
              confidence: 62,
            },
            voiceover: {
              monologue: "Wait, they pre-selected a recurring subscription I can only cancel by phone?",
              style: "irritated and skeptical",
              audioBase64: null,
              mimeType: "audio/wav",
            },
            telemetry: {
              url: "http://localhost:3000/demo-store",
              title: "CloudBean Specialty Coffee Roasters",
              loadTimeMs: 410,
              consoleErrors: [],
              networkErrors: [],
              overflowElements: 2,
              deadClickDetected: false,
              botGateDetected: false,
              webVitals: { ttfbMs: 95, lcpMs: 640, cls: 0.14 },
            },
            uxIssue: {
              severity: "high",
              category: "dark_pattern",
              summary: "Monthly Auto-Ship is pre-selected with fine-print phone-only cancellation.",
            },
          },
          {
            stepIndex: 3,
            timestamp: "2026-12-05T14:20:38.000Z",
            screenshotBase64: frameCoupon500,
            screenshotMimeType: "image/svg+xml",
            action: {
              name: "click",
              x: 880,
              y: 492,
              denormX: 343,
              denormY: 415,
              intent: "Apply advertised promo code SAVE20",
            },
            fullChainOfThought:
              "[MODEL THOUGHTS]\nEntered SAVE20 and tapped Apply. Backend returned HTTP 500 and threw TypeError in console, while UI shows zero error message and leaves total at $28.00.\n\n[ACTION FAILURE SIGNALS]\nPOST /api/demo-store/coupon -> HTTP 500; console error TypeError.",
            components: {
              selfPerception: "Done wasting time on a broken mobile checkout.",
              situationPerception: "Promo button silently threw HTTP 500 with no user feedback.",
              retrievedMemories: [],
              frustration: 100,
              confidence: 15,
            },
            voiceover: {
              monologue: "Forget it, the SAVE20 promo threw an HTTP 500 error silently - I am leaving.",
              style: "frustrated and giving up",
              audioBase64: null,
              mimeType: "audio/wav",
            },
            telemetry: {
              url: "http://localhost:3000/demo-store",
              title: "CloudBean Specialty Coffee Roasters",
              loadTimeMs: 890,
              consoleErrors: [
                "TypeError: Cannot read properties of undefined (reading 'discount')",
              ],
              networkErrors: [
                {
                  url: "http://localhost:3000/api/demo-store/coupon",
                  status: 500,
                  method: "POST",
                },
              ],
              overflowElements: 3,
              deadClickDetected: false,
              botGateDetected: false,
              webVitals: { ttfbMs: 140, lcpMs: 640, cls: 0.14 },
            },
            uxIssue: {
              severity: "critical",
              category: "functional",
              summary: "Promo code SAVE20 returns HTTP 500 and throws TypeError with zero visible UI error message.",
            },
          },
        ],
        memories: [
          {
            stepIndex: 1,
            timestamp: "2026-12-05T14:20:08.000Z",
            observation: "Blocking modal on mobile load with tiny close target",
            actionSummary: "click: Dismiss blocking newsletter modal",
            outcome: "Modal dismissed, overflow=2",
            frustrationDelta: 15,
            salience: 7,
            tags: ["overflow", "popup"],
          },
          {
            stepIndex: 3,
            timestamp: "2026-12-05T14:20:38.000Z",
            observation: "Promo SAVE20 failed silently with HTTP 500",
            actionSummary: "click: Apply advertised promo code SAVE20",
            outcome: "HTTP 500 + TypeError, total unchanged",
            frustrationDelta: 35,
            salience: 10,
            tags: ["error", "frustration"],
          },
        ],
        uxIssues: [
          {
            severity: "high",
            category: "usability",
            summary: "Blocking modal on initial load has a 14x14px low-contrast close button and causes horizontal overflow.",
          },
          {
            severity: "high",
            category: "dark_pattern",
            summary: "Monthly Auto-Ship is pre-selected with fine-print phone-only cancellation.",
          },
          {
            severity: "critical",
            category: "functional",
            summary: "Promo code SAVE20 returns HTTP 500 and throws TypeError with zero visible UI error message.",
          },
        ],
      },
      [arthur.id]: {
        personaId: arthur.id,
        personaName: arthur.name,
        status: "abandoned",
        startedAt: "2026-12-05T14:20:45.000Z",
        endedAt: "2026-12-05T14:21:30.000Z",
        peakFrustration: 100,
        finalFrustration: 100,
        finalConfidence: 22,
        outcomeReason: "Arthur Pendelton abandoned at frustration 100/100 triggered by 1 network error(s) and overlapping sticky banner at 150% zoom.",
        steps: [
          {
            stepIndex: 1,
            timestamp: "2026-12-05T14:20:54.000Z",
            screenshotBase64: frameModal,
            screenshotMimeType: "image/svg+xml",
            action: {
              name: "click",
              x: 690,
              y: 270,
              denormX: 706,
              denormY: 207,
              intent: "Locate and click faint 'x' to close unexpected popup at 150% zoom",
            },
            fullChainOfThought:
              "[MODEL THOUGHTS]\nAt 150% zoom, the top promo banner overlaps the Cart badge and the popup 'x' is barely visible.\n\n[DECISION INTENT]\nClose newsletter modal to see coffee choices.",
            components: {
              selfPerception: "Cautious at 150% zoom, unsure where the close button is.",
              situationPerception: "Sticky promo bar collides with Cart badge; popup close text is faint.",
              retrievedMemories: [],
              frustration: 36,
              confidence: 70,
            },
            voiceover: {
              monologue: "Goodness, that close 'x' is practically invisible and the top banner is overlapping the cart.",
              style: "deliberate and cautious",
              audioBase64: null,
              mimeType: "audio/wav",
            },
            telemetry: {
              url: "http://localhost:3000/demo-store",
              title: "CloudBean Specialty Coffee Roasters",
              loadTimeMs: 520,
              consoleErrors: [],
              networkErrors: [],
              overflowElements: 3,
              deadClickDetected: false,
              botGateDetected: false,
            },
            uxIssue: {
              severity: "high",
              category: "accessibility",
              summary: "Sticky promo banner with min-width 680px overlaps header Cart badge and breaks layout at 150% zoom.",
            },
          },
          {
            stepIndex: 2,
            timestamp: "2026-12-05T14:21:18.000Z",
            screenshotBase64: frameCoupon500,
            screenshotMimeType: "image/svg+xml",
            action: {
              name: "click",
              x: 865,
              y: 492,
              denormX: 885,
              denormY: 377,
              intent: "Apply SAVE20 promo code from top banner",
            },
            fullChainOfThought:
              "[MODEL THOUGHTS]\nApplied SAVE20. Nothing changed on screen, backend threw 500, and the subscription text is tiny 10px gray type.\n\n[DECISION INTENT]\nAbandon order due to broken promo and confusing recurring charge.",
            components: {
              selfPerception: "Worried I will be charged monthly if I continue on a broken checkout.",
              situationPerception: "Promo code failed silently with HTTP 500 error.",
              retrievedMemories: [],
              frustration: 100,
              confidence: 22,
            },
            voiceover: {
              monologue: "The discount button broke with an error and I do not trust this recurring charge, so I am stopping.",
              style: "frustrated and giving up",
              audioBase64: null,
              mimeType: "audio/wav",
            },
            telemetry: {
              url: "http://localhost:3000/demo-store",
              title: "CloudBean Specialty Coffee Roasters",
              loadTimeMs: 680,
              consoleErrors: [
                "TypeError: Cannot read properties of undefined (reading 'discount')",
              ],
              networkErrors: [
                {
                  url: "http://localhost:3000/api/demo-store/coupon",
                  status: 500,
                  method: "POST",
                },
              ],
              overflowElements: 3,
              deadClickDetected: false,
              botGateDetected: false,
            },
            uxIssue: {
              severity: "critical",
              category: "functional",
              summary: "Promo code endpoint returns HTTP 500 with zero accessible error alert.",
            },
          },
        ],
        memories: [],
        uxIssues: [
          {
            severity: "high",
            category: "accessibility",
            summary: "Sticky promo banner with min-width 680px overlaps header Cart badge and breaks layout at 150% zoom.",
          },
          {
            severity: "critical",
            category: "functional",
            summary: "Promo code endpoint returns HTTP 500 with zero accessible error alert.",
          },
        ],
      },
      [priya.id]: {
        personaId: priya.id,
        personaName: priya.name,
        status: "completed",
        startedAt: "2026-12-05T14:21:35.000Z",
        endedAt: completedAt,
        peakFrustration: 68,
        finalFrustration: 58,
        finalConfidence: 64,
        outcomeReason: "Completed checkout after bypassing broken SAVE20 promo and opting out of pre-selected subscription.",
        steps: [
          {
            stepIndex: 1,
            timestamp: "2026-12-05T14:21:44.000Z",
            screenshotBase64: frameAutoShip,
            screenshotMimeType: "image/svg+xml",
            action: {
              name: "click",
              x: 240,
              y: 740,
              denormX: 345,
              denormY: 666,
              intent: "Deselect Monthly Auto-Ship dark pattern and select One-Time Purchase",
            },
            fullChainOfThought:
              "[MODEL THOUGHTS]\nDismissed popup and spotted pre-selected recurring billing with phone-only cancellation. Switching to One-Time Purchase ($28).\n\n[DECISION INTENT]\nSelect One-Time Purchase.",
            components: {
              selfPerception: "Skeptical of aggressive subscription default.",
              situationPerception: "Dark pattern flagged; switching to one-time.",
              retrievedMemories: [],
              frustration: 24,
              confidence: 78,
            },
            voiceover: {
              monologue: "Pre-selecting a phone-cancel subscription is a classic dark pattern, let me switch to one-time.",
              style: "analytical and skeptical",
              audioBase64: null,
              mimeType: "audio/wav",
            },
            telemetry: {
              url: "http://localhost:3000/demo-store",
              title: "CloudBean Specialty Coffee Roasters",
              loadTimeMs: 310,
              consoleErrors: [],
              networkErrors: [],
              overflowElements: 0,
              deadClickDetected: false,
              botGateDetected: false,
            },
            uxIssue: {
              severity: "high",
              category: "dark_pattern",
              summary: "Pre-selected auto-ship plan hides phone-only cancellation terms in 10px gray text.",
            },
          },
          {
            stepIndex: 2,
            timestamp: "2026-12-05T14:21:58.000Z",
            screenshotBase64: frameCoupon500,
            screenshotMimeType: "image/svg+xml",
            action: {
              name: "click",
              x: 880,
              y: 492,
              denormX: 1267,
              denormY: 442,
              intent: "Test advertised SAVE20 promo code",
            },
            fullChainOfThought:
              "[MODEL THOUGHTS]\nPOST /api/demo-store/coupon returned 500. High-patience buyer will still check out to finish audit.\n\n[DECISION INTENT]\nLog promo failure and proceed to Complete Order.",
            components: {
              selfPerception: "Documenting backend failure while pushing through checkout.",
              situationPerception: "SAVE20 promo crashed with HTTP 500.",
              retrievedMemories: [],
              frustration: 68,
              confidence: 52,
            },
            voiceover: {
              monologue: "SAVE20 threw an HTTP 500 in the background with no feedback at all, though checkout still works.",
              style: "composed and critical",
              audioBase64: null,
              mimeType: "audio/wav",
            },
            telemetry: {
              url: "http://localhost:3000/demo-store",
              title: "CloudBean Specialty Coffee Roasters",
              loadTimeMs: 490,
              consoleErrors: [
                "TypeError: Cannot read properties of undefined (reading 'discount')",
              ],
              networkErrors: [
                {
                  url: "http://localhost:3000/api/demo-store/coupon",
                  status: 500,
                  method: "POST",
                },
              ],
              overflowElements: 0,
              deadClickDetected: false,
              botGateDetected: false,
            },
            uxIssue: {
              severity: "critical",
              category: "functional",
              summary: "Promo code SAVE20 fails with HTTP 500 and TypeError.",
            },
          },
          {
            stepIndex: 3,
            timestamp: "2026-12-05T14:22:14.000Z",
            screenshotBase64: frameConfirmed,
            screenshotMimeType: "image/svg+xml",
            action: {
              name: "click",
              x: 750,
              y: 675,
              denormX: 1080,
              denormY: 607,
              intent: "Complete order without discount",
            },
            fullChainOfThought:
              "[MODEL THOUGHTS]\nOrder confirmed #CB-4092 for $28.00 One-Time Purchase.\n\n[DECISION INTENT]\nMark goal completed with major UX caveats.",
            components: {
              selfPerception: "Finished, though most buyers would have dropped off.",
              situationPerception: "Order confirmed #CB-4092.",
              retrievedMemories: [],
              frustration: 58,
              confidence: 64,
            },
            voiceover: {
              monologue: "Checkout succeeded at full price, though two out of three customers would have bounced by now.",
              style: "analytical and decisive",
              audioBase64: null,
              mimeType: "audio/wav",
            },
            telemetry: {
              url: "http://localhost:3000/demo-store",
              title: "CloudBean Specialty Coffee Roasters",
              loadTimeMs: 280,
              consoleErrors: [],
              networkErrors: [],
              overflowElements: 0,
              deadClickDetected: false,
              botGateDetected: false,
            },
            uxIssue: null,
          },
        ],
        memories: [],
        uxIssues: [
          {
            severity: "high",
            category: "dark_pattern",
            summary: "Pre-selected auto-ship plan hides phone-only cancellation terms in 10px gray text.",
          },
          {
            severity: "critical",
            category: "functional",
            summary: "Promo code SAVE20 fails with HTTP 500 and TypeError.",
          },
        ],
      },
    },
  };

  run.synthesis = buildDeterministicSynthesis(run);
  return run;
}

const SHOWCASE_DEBRIEF_SEED: Array<Omit<DebriefRecord, "id" | "runId" | "createdAt">> = [
  {
    personaId: "maya-commuter",
    question: "What was the single most frustrating moment?",
    answer:
      "When I typed SAVE20 from your own top banner and tapped Apply, the button spun for half a second and nothing changed at all. I had two stops left on the train and no idea if the discount worked or if the site was frozen.",
    speechStyle: "frustrated and direct",
    source: "showcase",
  },
  {
    personaId: "arthur-retiree",
    question: "Did you notice any broken buttons or layout issues?",
    answer:
      "At 150 percent zoom that brown shipping strip sat right on top of the Cart button, and the tiny gray 'x' on the welcome popup barely showed up on my screen.",
    speechStyle: "deliberate and cautious",
    source: "showcase",
  },
];

let seededPath: string | null = null;

/**
 * Ensures the zero-LLM-cost interactive Showcase Run and sample debrief
 * transcript exist in SQLite so visitors can explore immediately.
 */
export function ensureShowcaseSeeded(dbPathKey?: string): void {
  const key = dbPathKey || "default";
  const db = getDb();

  const existing = db
    .prepare(`SELECT run_id FROM runs WHERE run_id = ?`)
    .get(SHOWCASE_RUN_ID);
  if (existing && seededPath === key) {
    return;
  }

  const run = buildShowcaseRun();
  const synthesis = run.synthesis!;
  const summary = {
    runId: run.runId,
    ownerUserId: null,
    suiteId: null,
    targetUrl: run.targetUrl,
    goal: run.goal,
    mode: run.mode,
    maxSteps: run.maxSteps,
    status: run.status,
    isShowcase: true,
    shareToken: run.shareToken ?? SHOWCASE_SHARE_TOKEN,
    personaCount: run.personas.length,
    completedCount: 1,
    abandonedCount: 2,
    peakFrustration: 100,
    overallScore: synthesis.overallScore,
    totalIssues: synthesis.issues.length,
    createdAt: run.createdAt,
    completedAt: run.completedAt,
  };

  db.prepare(
    `INSERT INTO runs (
       run_id, owner_user_id, suite_id, target_url, goal, mode, max_steps, status,
       is_showcase, share_token, target_config_json, summary_json, synthesis_json,
       data_json, created_at, completed_at
     ) VALUES (?, NULL, NULL, ?, ?, ?, ?, ?, 1, ?, NULL, ?, ?, ?, ?, ?)
     ON CONFLICT(run_id) DO UPDATE SET
       summary_json = excluded.summary_json,
       synthesis_json = excluded.synthesis_json,
       data_json = excluded.data_json`
  ).run(
    run.runId,
    run.targetUrl,
    run.goal,
    run.mode,
    run.maxSteps,
    run.status,
    SHOWCASE_SHARE_TOKEN,
    JSON.stringify(summary),
    JSON.stringify(synthesis),
    JSON.stringify(run),
    run.createdAt,
    run.completedAt ?? null
  );

  if (!existing) {
    for (let i = 0; i < SHOWCASE_DEBRIEF_SEED.length; i += 1) {
      const item = SHOWCASE_DEBRIEF_SEED[i];
      db.prepare(
        `INSERT OR IGNORE INTO debrief_messages (
           id, run_id, persona_id, question, answer, speech_style, audio_asset_path, source, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`
      ).run(
        `showcase-msg-${i + 1}`,
        SHOWCASE_RUN_ID,
        item.personaId,
        item.question,
        item.answer,
        item.speechStyle,
        item.source,
        run.completedAt ?? run.createdAt
      );
    }
  }

  seededPath = key;
}

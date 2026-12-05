import {
  ConcordiaPersonaSchema,
  type ConcordiaPersona,
  type DeviceMode,
} from "@/lib/types";

const RAW_PRESETS: ConcordiaPersona[] = [
  {
    id: "maya-commuter",
    name: "Maya Lin",
    age: 26,
    role: "Rushed Subway Commuter",
    backstory:
      "Product designer commuting on a spotty underground connection with one hand on the phone and two stops left before her transfer.",
    techLiteracy: "high",
    patienceBudget: 35,
    goal: "Complete the primary signup or checkout flow before the next station.",
    abandonmentTriggers: [
      "Slow or unresponsive buttons on mobile",
      "Horizontal overflow or clipped tap targets",
      "Multi-step forms that reset on network hiccups",
    ],
    deviceChaos: {
      viewportWidth: 390,
      viewportHeight: 844,
      networkLatencyMs: 450,
      zoomPercent: 100,
      isMobile: true,
    },
    voice: {
      voiceId: null,
      voiceDescription:
        "Fast-paced young adult female voice with crisp, impatient delivery.",
      gender: "female",
      languageCode: "en-US",
      baselineStyle: "brisk and impatient",
    },
  },
  {
    id: "arthur-retiree",
    name: "Arthur Pendelton",
    age: 71,
    role: "Retired Teacher",
    backstory:
      "Former high school history teacher browsing from his home desk at 150 percent browser zoom so text and buttons stay legible.",
    techLiteracy: "low",
    patienceBudget: 55,
    goal: "Find clear pricing, understand what the service does, and locate support contact details.",
    abandonmentTriggers: [
      "Overlapping text or broken layout at 150% zoom",
      "Vague icon-only buttons without clear labels",
      "Unexpected popups or jargon-heavy error messages",
    ],
    deviceChaos: {
      viewportWidth: 1024,
      viewportHeight: 768,
      networkLatencyMs: 100,
      zoomPercent: 150,
      isMobile: false,
    },
    voice: {
      voiceId: null,
      voiceDescription:
        "Warm, measured older male voice speaking deliberately with mild caution.",
      gender: "male",
      languageCode: "en-US",
      baselineStyle: "deliberate and cautious",
    },
  },
  {
    id: "priya-revops",
    name: "Priya Nair",
    age: 38,
    role: "Skeptical RevOps Buyer",
    backstory:
      "VP of Revenue Operations evaluating new SaaS tools for a 200-person team, scanning immediately for transparent pricing, security proof, and hidden friction.",
    techLiteracy: "high",
    patienceBudget: 60,
    goal: "Verify enterprise pricing, integration details, and book a demo or start a trial without dark patterns.",
    abandonmentTriggers: [
      "Hidden pricing gated behind forced sales calls",
      "Broken links or 4xx/5xx network errors on docs or pricing",
      "Forced credit card or deceptive consent checkboxes",
    ],
    deviceChaos: {
      viewportWidth: 1440,
      viewportHeight: 900,
      networkLatencyMs: 0,
      zoomPercent: 100,
      isMobile: false,
    },
    voice: {
      voiceId: null,
      voiceDescription:
        "Sharp, analytical adult female voice with composed, skeptical tone.",
      gender: "female",
      languageCode: "en-US",
      baselineStyle: "analytical and skeptical",
    },
  },
  {
    id: "sam-bargain",
    name: "Sam Rivera",
    age: 22,
    role: "Distracted Bargain Hunter",
    backstory:
      "College senior comparing three tabs at once on an older compact phone, skimming for promo codes, free tiers, and instant value.",
    techLiteracy: "medium",
    patienceBudget: 45,
    goal: "Find the cheapest tier or discount code and reach the final confirmation screen.",
    abandonmentTriggers: [
      "Surprise fees revealed late in the flow",
      "Cluttered mobile screens that hide the primary call to action",
      "Dead clicks on promo or tier toggle controls",
    ],
    deviceChaos: {
      viewportWidth: 375,
      viewportHeight: 667,
      networkLatencyMs: 250,
      zoomPercent: 100,
      isMobile: true,
    },
    voice: {
      voiceId: null,
      voiceDescription:
        "Casual, energetic young adult voice with upbeat, easily distracted cadence.",
      gender: "neutral",
      languageCode: "en-US",
      baselineStyle: "casual and restless",
    },
  },
];

export const PRESET_PERSONAS: ConcordiaPersona[] = RAW_PRESETS.map((preset) =>
  ConcordiaPersonaSchema.parse(preset)
);

export function getPresetById(id: string): ConcordiaPersona | undefined {
  return PRESET_PERSONAS.find((preset) => preset.id === id);
}

/**
 * Applies a studio-level device mode override ("desktop", "mobile", or "persona")
 * to a persona's viewport and latency settings.
 */
export function applyDeviceModeToPersona(
  persona: ConcordiaPersona,
  deviceMode: DeviceMode
): ConcordiaPersona {
  if (deviceMode === "persona") {
    return persona;
  }

  if (deviceMode === "desktop") {
    return {
      ...persona,
      deviceChaos: {
        ...persona.deviceChaos,
        viewportWidth: 1440,
        viewportHeight: 900,
        isMobile: false,
        networkLatencyMs: Math.min(persona.deviceChaos.networkLatencyMs, 150),
      },
    };
  }

  return {
    ...persona,
    deviceChaos: {
      ...persona.deviceChaos,
      viewportWidth: 390,
      viewportHeight: 844,
      isMobile: true,
    },
  };
}

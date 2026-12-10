import type {
  ExecutiveSynthesis,
  PersonaRunState,
  StressTestRun,
  SynthesizedIssue,
  UxIssueReport,
} from "@/lib/types";

const SEVERITY_WEIGHT: Record<SynthesizedIssue["severity"], number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

function normalizePath(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    return u.pathname || "/";
  } catch {
    return rawUrl.slice(0, 80);
  }
}

function normalizeConsoleError(message: string): string {
  return message
    .replace(/https?:\/\/[^\s)]+/g, "<url>")
    .replace(/\b\d+\b/g, "<n>")
    .trim()
    .slice(0, 140);
}

interface MutableCluster {
  key: string;
  title: string;
  severity: SynthesizedIssue["severity"];
  category: SynthesizedIssue["category"];
  affectedPersonas: Set<string>;
  affectedPersonaNames: Set<string>;
  occurrenceCount: number;
  firstSeenStep: number;
  url: string;
  evidence: string;
  recommendedFix: string;
}

function upsertCluster(
  map: Map<string, MutableCluster>,
  params: {
    key: string;
    title: string;
    severity: SynthesizedIssue["severity"];
    category: SynthesizedIssue["category"];
    personaId: string;
    personaName: string;
    stepIndex: number;
    url: string;
    evidence: string;
    recommendedFix: string;
  }
): void {
  const existing = map.get(params.key);
  if (existing) {
    existing.affectedPersonas.add(params.personaId);
    existing.affectedPersonaNames.add(params.personaName);
    existing.occurrenceCount += 1;
    existing.firstSeenStep = Math.min(existing.firstSeenStep, params.stepIndex);
    if (SEVERITY_WEIGHT[params.severity] > SEVERITY_WEIGHT[existing.severity]) {
      existing.severity = params.severity;
    }
    return;
  }

  map.set(params.key, {
    key: params.key,
    title: params.title,
    severity: params.severity,
    category: params.category,
    affectedPersonas: new Set([params.personaId]),
    affectedPersonaNames: new Set([params.personaName]),
    occurrenceCount: 1,
    firstSeenStep: params.stepIndex,
    url: params.url,
    evidence: params.evidence,
    recommendedFix: params.recommendedFix,
  });
}

function countUniqueObjectiveBugs(run: StressTestRun): number {
  const keys = new Set<string>();
  for (const pRun of Object.values(run.personaRuns)) {
    for (const step of pRun.steps) {
      for (const net of step.telemetry.networkErrors) {
        keys.add(`net:${net.method}:${normalizePath(net.url)}:${net.status}`);
      }
      for (const con of step.telemetry.consoleErrors) {
        keys.add(`con:${normalizeConsoleError(con)}`);
      }
      if (step.telemetry.deadClickDetected) {
        keys.add(`dead:${normalizePath(step.telemetry.url)}:${step.action.intent}`);
      }
      if (step.telemetry.overflowElements > 0) {
        keys.add(`ovf:${normalizePath(step.telemetry.url)}`);
      }
    }
  }
  return keys.size;
}

/**
 * Deterministically clusters and deduplicates objective telemetry failures,
 * accessibility signals, and persona-reported UX issues across all personas.
 */
export function buildDeterministicSynthesis(run: StressTestRun): ExecutiveSynthesis {
  const clusters = new Map<string, MutableCluster>();
  const personaRuns = Object.values(run.personaRuns);

  for (const pRun of personaRuns) {
    for (const step of pRun.steps) {
      const pagePath = normalizePath(step.telemetry.url);

      for (const net of step.telemetry.networkErrors) {
        const netPath = normalizePath(net.url);
        const severity: SynthesizedIssue["severity"] =
          net.status >= 500 ? "critical" : net.status === 404 ? "high" : "medium";
        upsertCluster(clusters, {
          key: `net:${net.method}:${netPath}:${net.status}`,
          title: `HTTP ${net.status} failure on ${net.method} ${netPath}`,
          severity,
          category: "functional",
          personaId: pRun.personaId,
          personaName: pRun.personaName,
          stepIndex: step.stepIndex,
          url: step.telemetry.url,
          evidence: `${net.method} ${net.url} returned HTTP ${net.status} during "${step.action.intent}".`,
          recommendedFix:
            net.status >= 500
              ? `Fix server exception on ${net.method} ${netPath} and surface a clear inline error state to users instead of failing silently.`
              : `Verify endpoint route and client payload for ${net.method} ${netPath}, and handle ${net.status} responses gracefully in UI.`,
        });
      }

      for (const conErr of step.telemetry.consoleErrors) {
        const norm = normalizeConsoleError(conErr);
        upsertCluster(clusters, {
          key: `con:${norm}`,
          title: `Uncaught client error: ${conErr.slice(0, 72)}`,
          severity: "high",
          category: "functional",
          personaId: pRun.personaId,
          personaName: pRun.personaName,
          stepIndex: step.stepIndex,
          url: step.telemetry.url,
          evidence: `Console exception on ${pagePath}: ${conErr}`,
          recommendedFix: `Guard null/undefined response fields on ${pagePath} and add an error boundary + user-visible fallback message.`,
        });
      }

      if (step.telemetry.deadClickDetected) {
        upsertCluster(clusters, {
          key: `dead:${pagePath}:${step.action.intent.toLowerCase().slice(0, 48)}`,
          title: `Unresponsive control ("dead click") on ${pagePath}`,
          severity: "high",
          category: "usability",
          personaId: pRun.personaId,
          personaName: pRun.personaName,
          stepIndex: step.stepIndex,
          url: step.telemetry.url,
          evidence: `Clicking for "${step.action.intent}" produced zero DOM, focus, or network change.`,
          recommendedFix: `Ensure the interactive control has an active handler, sufficient hit-target size (>=44x44px), and immediate loading/feedback state.`,
        });
      }

      if (step.telemetry.overflowElements > 0) {
        upsertCluster(clusters, {
          key: `ovf:${pagePath}`,
          title: `Horizontal layout overflow on ${pagePath}`,
          severity: "medium",
          category: "accessibility",
          personaId: pRun.personaId,
          personaName: pRun.personaName,
          stepIndex: step.stepIndex,
          url: step.telemetry.url,
          evidence: `${step.telemetry.overflowElements} element(s) overflowed the viewport width on ${step.telemetry.url}.`,
          recommendedFix: `Remove fixed min-width constraints and ensure sticky/header bars wrap or flex cleanly across 390px viewports and 150% zoom.`,
        });
      }

      if (step.telemetry.accessibility) {
        for (const a11y of step.telemetry.accessibility.issues) {
          upsertCluster(clusters, {
            key: `a11y:${a11y.code}:${pagePath}`,
            title: `Accessibility gap (${a11y.code.replace(/_/g, " ")}) on ${pagePath}`,
            severity: a11y.count >= 3 ? "medium" : "low",
            category: "accessibility",
            personaId: pRun.personaId,
            personaName: pRun.personaName,
            stepIndex: step.stepIndex,
            url: step.telemetry.url,
            evidence: `${a11y.count} instance(s): ${a11y.sample}`,
            recommendedFix: `Add semantic labels (aria-label, associated <label>, or descriptive alt text) so screen readers and zoomed users can navigate.`,
          });
        }
      }

      if (step.uxIssue) {
        const uxKey = makeUxClusterKey(step.uxIssue, pagePath);
        upsertCluster(clusters, {
          key: uxKey,
          title: step.uxIssue.summary.slice(0, 96),
          severity: step.uxIssue.severity,
          category: step.uxIssue.category,
          personaId: pRun.personaId,
          personaName: pRun.personaName,
          stepIndex: step.stepIndex,
          url: step.telemetry.url,
          evidence: `Reported by ${pRun.personaName} at step ${step.stepIndex}: "${step.voiceover.monologue}"`,
          recommendedFix: suggestFixForUxCategory(step.uxIssue),
        });
      }
    }
  }

  const issues: SynthesizedIssue[] = Array.from(clusters.values())
    .map((cluster, idx) => ({
      id: `iss-${idx + 1}`,
      signature: cluster.key,
      title: cluster.title,
      severity: cluster.severity,
      category: cluster.category,
      affectedPersonas: Array.from(cluster.affectedPersonas),
      affectedPersonaNames: Array.from(cluster.affectedPersonaNames),
      occurrenceCount: cluster.occurrenceCount,
      firstSeenStep: cluster.firstSeenStep,
      url: cluster.url,
      evidence: cluster.evidence,
      recommendedFix: cluster.recommendedFix,
    }))
    .sort((a, b) => {
      const sevDiff = SEVERITY_WEIGHT[b.severity] - SEVERITY_WEIGHT[a.severity];
      if (sevDiff !== 0) return sevDiff;
      const personaDiff = b.affectedPersonas.length - a.affectedPersonas.length;
      if (personaDiff !== 0) return personaDiff;
      return b.occurrenceCount - a.occurrenceCount;
    });

  const totalPersonas = Math.max(1, personaRuns.length);
  const completedCount = personaRuns.filter((p) => p.status === "completed").length;
  const completionRate = Math.round((completedCount / totalPersonas) * 100);
  const avgPeakFrustration = Math.round(
    personaRuns.reduce((sum, p) => sum + p.peakFrustration, 0) / totalPersonas
  );
  const totalObjectiveBugs = countUniqueObjectiveBugs(run);

  const penalty = issues.reduce((sum, item) => {
    const base =
      item.severity === "critical"
        ? 18
        : item.severity === "high"
          ? 11
          : item.severity === "medium"
            ? 6
            : 2;
    return sum + base;
  }, 0);

  const rawScore = Math.round(
    completionRate * 0.45 + (100 - avgPeakFrustration) * 0.35 + Math.max(0, 20 - penalty * 0.4)
  );
  const overallScore = Math.max(5, Math.min(100, rawScore));

  const topIssue = issues[0];
  const topRecommendation = topIssue
    ? `Priority 1 (${topIssue.severity.toUpperCase()}): ${topIssue.recommendedFix}`
    : "No critical blockers detected; continue monitoring key conversion steps.";

  const narrativeSummary =
    issues.length > 0
      ? `${completedCount}/${personaRuns.length} personas completed "${run.goal}" (avg peak frustration ${avgPeakFrustration}%). ${issues.length} deduplicated UX/technical issues were surfaced, led by "${topIssue.title}" affecting ${topIssue.affectedPersonaNames.join(", ")}.`
      : `${completedCount}/${personaRuns.length} personas completed "${run.goal}" with ${avgPeakFrustration}% average peak frustration and zero objective regressions.`;

  return {
    overallScore,
    completionRate,
    avgPeakFrustration,
    totalObjectiveBugs,
    narrativeSummary,
    topRecommendation,
    issues,
    generatedAt: new Date().toISOString(),
  };
}

function makeUxClusterKey(issue: UxIssueReport, pagePath: string): string {
  const words = issue.summary
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4)
    .slice(0, 4)
    .sort()
    .join("-");
  return `ux:${issue.category}:${pagePath}:${words || "general"}`;
}

function suggestFixForUxCategory(issue: UxIssueReport): string {
  switch (issue.category) {
    case "dark_pattern":
      return `Remove deceptive defaults or forced opt-ins (${issue.summary}); make one-time vs recurring pricing neutral and explicit.`;
    case "accessibility":
      return `Improve visual contrast, tap-target size (>=44px), and zoom/mobile responsiveness (${issue.summary}).`;
    case "performance":
      return `Optimize slow network/render bottleneck and display explicit loading indicators (${issue.summary}).`;
    case "functional":
      return `Repair broken interaction or backend handler (${issue.summary}) and surface clear recovery UI.`;
    case "usability":
    default:
      return `Clarify hierarchy, copy, and user feedback around: ${issue.summary}`;
  }
}

export function formatMarkdownReport(run: StressTestRun): string {
  const synthesis = run.synthesis ?? buildDeterministicSynthesis(run);
  const lines: string[] = [
    `# PersonaPulse UX Stress-Test Report`,
    ``,
    `- **Run ID:** \`${run.runId}\``,
    `- **Target URL:** ${run.targetUrl}`,
    `- **Goal:** ${run.goal}`,
    `- **Status:** ${run.status}`,
    `- **UX Health Score:** ${synthesis.overallScore}/100`,
    `- **Goal Completion Rate:** ${synthesis.completionRate}%`,
    `- **Avg Peak Frustration:** ${synthesis.avgPeakFrustration}%`,
    ``,
    `## Executive Summary`,
    ``,
    synthesis.narrativeSummary,
    ``,
    `> **Top Recommendation:** ${synthesis.topRecommendation}`,
    ``,
    `## Persona Outcomes`,
    ``,
    `| Persona | Role | Status | Steps | Peak Frustration |`,
    `| :--- | :--- | :--- | :--- | :--- |`,
  ];

  for (const persona of run.personas) {
    const pRun: PersonaRunState | undefined = run.personaRuns[persona.id];
    if (!pRun) continue;
    lines.push(
      `| ${persona.name} | ${persona.role} | ${pRun.status} | ${pRun.steps.length}/${run.maxSteps} | ${Math.round(pRun.peakFrustration)}% |`
    );
  }

  lines.push(``, `## Prioritized Findings (${synthesis.issues.length})`, ``);

  for (const issue of synthesis.issues) {
    lines.push(
      `### [${issue.severity.toUpperCase()}] ${issue.title}`,
      `- **Category:** ${issue.category}`,
      `- **Affected Personas:** ${issue.affectedPersonaNames.join(", ")} (${issue.occurrenceCount} occurrence(s), first seen Step ${issue.firstSeenStep})`,
      `- **URL:** ${issue.url}`,
      `- **Evidence:** ${issue.evidence}`,
      `- **Recommended Fix:** ${issue.recommendedFix}`,
      ``
    );
  }

  return lines.join("\n");
}

export function formatIssueTicket(
  issue: SynthesizedIssue,
  run: StressTestRun,
  format: "github" | "linear" | "jira"
): string {
  const header =
    format === "jira"
      ? `h2. [${issue.severity.toUpperCase()}] ${issue.title}`
      : `## [${issue.severity.toUpperCase()}] ${issue.title}`;

  const body = [
    header,
    ``,
    `**Target URL:** ${issue.url}`,
    `**Category:** ${issue.category}`,
    `**Affected Personas:** ${issue.affectedPersonaNames.join(", ")} (${issue.occurrenceCount}x, first seen Step ${issue.firstSeenStep})`,
    `**Run ID:** \`${run.runId}\``,
    ``,
    `### Evidence`,
    issue.evidence,
    ``,
    `### Recommended Fix`,
    issue.recommendedFix,
  ];

  return body.join("\n");
}

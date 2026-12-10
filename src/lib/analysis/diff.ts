import { buildDeterministicSynthesis } from "@/lib/analysis/synthesis";
import type { RunDiffReport, StressTestRun, SynthesizedIssue } from "@/lib/types";

function buildIssueMap(issues: SynthesizedIssue[]): Map<string, SynthesizedIssue> {
  const map = new Map<string, SynthesizedIssue>();
  const counts = new Map<string, number>();

  for (const iss of issues) {
    const baseSig = iss.signature || `${iss.category}:${iss.title.toLowerCase().trim()}`;
    const seen = (counts.get(baseSig) ?? 0) + 1;
    counts.set(baseSig, seen);
    const key = seen === 1 ? baseSig : `${baseSig}#${seen}`;
    map.set(key, iss);
  }
  return map;
}

/**
 * Compares a baseline run against a target (newer) run to quantify UX
 * regressions, resolved issues, completion rate shifts, and frustration deltas.
 */
export function compareRuns(
  baseRun: StressTestRun,
  targetRun: StressTestRun
): RunDiffReport {
  const baseSyn = baseRun.synthesis ?? buildDeterministicSynthesis(baseRun);
  const targetSyn = targetRun.synthesis ?? buildDeterministicSynthesis(targetRun);

  const baseMap = buildIssueMap(baseSyn.issues);
  const targetMap = buildIssueMap(targetSyn.issues);

  const resolvedIssues: SynthesizedIssue[] = [];
  const persistentIssues: SynthesizedIssue[] = [];
  const newIssues: SynthesizedIssue[] = [];

  for (const [sig, iss] of baseMap.entries()) {
    if (targetMap.has(sig)) {
      persistentIssues.push(targetMap.get(sig)!);
    } else {
      resolvedIssues.push(iss);
    }
  }

  for (const [sig, iss] of targetMap.entries()) {
    if (!baseMap.has(sig)) {
      newIssues.push(iss);
    }
  }

  const personaShifts: RunDiffReport["personaShifts"] = [];
  const seenPersonaIds = new Set<string>();

  for (const p of [...baseRun.personas, ...targetRun.personas]) {
    if (seenPersonaIds.has(p.id)) {
      continue;
    }
    seenPersonaIds.add(p.id);
    const bRun = baseRun.personaRuns[p.id];
    const tRun = targetRun.personaRuns[p.id];
    personaShifts.push({
      personaId: p.id,
      personaName: p.name,
      baseStatus: bRun?.status ?? "missing",
      targetStatus: tRun?.status ?? "missing",
      frustrationDelta: Math.round(
        (tRun?.peakFrustration ?? 0) - (bRun?.peakFrustration ?? 0)
      ),
      stepsDelta: (tRun?.steps.length ?? 0) - (bRun?.steps.length ?? 0),
    });
  }

  return {
    baseRunId: baseRun.runId,
    targetRunId: targetRun.runId,
    baseCreatedAt: baseRun.createdAt,
    targetCreatedAt: targetRun.createdAt,
    completionRateDelta: targetSyn.completionRate - baseSyn.completionRate,
    avgPeakFrustrationDelta:
      targetSyn.avgPeakFrustration - baseSyn.avgPeakFrustration,
    overallScoreDelta: targetSyn.overallScore - baseSyn.overallScore,
    resolvedIssues,
    newIssues,
    persistentIssues,
    personaShifts,
  };
}

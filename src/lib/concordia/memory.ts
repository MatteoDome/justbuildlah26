import type { MemoryEntry } from "@/lib/types";

const FAILURE_TAGS = new Set([
  "error",
  "dead_click",
  "overflow",
  "broken",
  "frustration",
]);

const SCORE_WEIGHTS = {
  keywordOverlap: 0.35,
  failureTagBoost: 0.25,
  salience: 0.25,
  recency: 0.15,
} as const;

const RECENCY_DECAY_RATE = 0.15;
const MIN_SALIENCE = 1;
const MAX_SALIENCE = 10;

function tokenize(text: string): Set<string> {
  const matches = text.toLowerCase().match(/[a-z0-9_]+/g);
  if (!matches) {
    return new Set();
  }
  const tokens = new Set<string>();
  for (const token of matches) {
    if (token.length >= 2) {
      tokens.add(token);
    }
  }
  return tokens;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export class AssociativeMemoryBank {
  private readonly entries: MemoryEntry[] = [];

  constructor(initialEntries: MemoryEntry[] = []) {
    for (const entry of initialEntries) {
      this.entries.push(entry);
    }
  }

  add(entry: MemoryEntry): void {
    this.entries.push(entry);
  }

  getAll(): MemoryEntry[] {
    return [...this.entries];
  }

  size(): number {
    return this.entries.length;
  }

  retrieve(queryText: string, topK = 4): MemoryEntry[] {
    if (this.entries.length === 0 || topK <= 0) {
      return [];
    }

    const queryTokens = tokenize(queryText);
    const maxStepIndex = this.entries.reduce(
      (max, entry) => Math.max(max, entry.stepIndex),
      0
    );

    const scored = this.entries.map((entry) => ({
      entry,
      score: this.scoreEntry(entry, queryTokens, maxStepIndex),
    }));

    scored.sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      return b.entry.stepIndex - a.entry.stepIndex;
    });

    return scored.slice(0, topK).map((item) => item.entry);
  }

  private scoreEntry(
    entry: MemoryEntry,
    queryTokens: Set<string>,
    maxStepIndex: number
  ): number {
    const entryText = [
      entry.observation,
      entry.actionSummary,
      entry.outcome,
      entry.tags.join(" "),
    ].join(" ");
    const entryTokens = tokenize(entryText);

    let keywordScore = 0;
    if (queryTokens.size > 0) {
      let overlapCount = 0;
      for (const token of queryTokens) {
        if (entryTokens.has(token)) {
          overlapCount += 1;
        }
      }
      keywordScore = overlapCount / queryTokens.size;
    }

    let failureTagCount = 0;
    for (const tag of entry.tags) {
      if (FAILURE_TAGS.has(tag.toLowerCase())) {
        failureTagCount += 1;
      }
    }
    const failureTagScore = Math.min(failureTagCount, 2) / 2;

    const clampedSalience = clamp(entry.salience, MIN_SALIENCE, MAX_SALIENCE);
    const salienceScore = clampedSalience / MAX_SALIENCE;

    const stepAge = Math.max(0, maxStepIndex - entry.stepIndex);
    const recencyScore = Math.exp(-RECENCY_DECAY_RATE * stepAge);

    return (
      keywordScore * SCORE_WEIGHTS.keywordOverlap +
      failureTagScore * SCORE_WEIGHTS.failureTagBoost +
      salienceScore * SCORE_WEIGHTS.salience +
      recencyScore * SCORE_WEIGHTS.recency
    );
  }
}

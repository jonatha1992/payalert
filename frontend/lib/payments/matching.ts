import type { ExpectedPayment, MatchDecision, NormalizedTransaction } from './types';

export type MatchingExpectedPayment = Omit<ExpectedPayment, 'providerOrderId' | 'checkoutUrl' | 'match_candidates'>;

export interface MatchOptions {
  earlyToleranceMs?: number;
}

export interface MatchEvidence {
  decision: 'SUGGESTED' | 'MANUAL_REVIEW';
  score: number;
  amount: number;
  currency: string;
  reference: string | null;
  createdAt: string;
  expiresAt: string;
  provider: string | null;
}

export interface MatchCandidate {
  id: string;
  score: number;
  amount: number;
  currency: string;
  reference: string | null;
  createdAt: string;
  expiresAt: string;
  /** Ranked, privacy-safe evidence from the matching engine. */
  evidence?: MatchEvidence;
}

export interface MatchResult {
  decision: MatchDecision;
  expectedPaymentId?: string;
  candidates: MatchCandidate[];
}

export function scoreCandidate(
  tx: NormalizedTransaction, expected: MatchingExpectedPayment, opts: MatchOptions = {},
): number {
  if (expected.status !== 'WAITING') return 0;
  let score = 0;
  if (Math.abs(tx.amount - expected.amount) < 0.005) score += 60;
  if (tx.currency === expected.currency) score += 10;
  const occurredAt = Date.parse(tx.occurredAt);
  if (occurredAt >= Date.parse(expected.createdAt) - (opts.earlyToleranceMs ?? 120_000)
    && occurredAt <= Date.parse(expected.expiresAt)) score += 20;
  if (tx.externalReference === expected.id) score += 10;
  if (expected.provider === tx.provider) score += 20;
  return score;
}

export function matchTransaction(
  tx: NormalizedTransaction, candidates: readonly MatchingExpectedPayment[], opts: MatchOptions = {},
): MatchResult {
  const waiting = candidates.filter((candidate) => candidate.status === 'WAITING');
  const waitingById = new Map(waiting.map((candidate) => [candidate.id, candidate]));
  const scores = waiting.map((candidate) => ({
    id: candidate.id,
    score: scoreCandidate(tx, candidate, opts),
    amount: candidate.amount,
    currency: candidate.currency,
    reference: candidate.reference,
    createdAt: candidate.createdAt,
    expiresAt: candidate.expiresAt,
    evidence: undefined,
  }))
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const reference = tx.externalReference === null ? undefined : waitingById.get(tx.externalReference);
  if (reference) return { decision: 'AUTO', expectedPaymentId: reference.id, candidates: scores };
  const eligible = scores.filter((candidate) => candidate.score >= 70);
  if (eligible.length > 1) {
    const evidence = eligible.map((candidate) => ({ ...candidate,
      evidence: { decision: 'MANUAL_REVIEW' as const, score: candidate.score, amount: candidate.amount,
        currency: candidate.currency, reference: candidate.reference, createdAt: candidate.createdAt,
        expiresAt: candidate.expiresAt, provider: waitingById.get(candidate.id)?.provider ?? null },
    }));
    return { decision: 'MANUAL_REVIEW', candidates: evidence };
  }
  if (!eligible.length) return { decision: 'NO_MATCH', candidates: scores };
  const best = eligible[0];
  if (best.score >= 90) return { decision: 'AUTO', expectedPaymentId: best.id, candidates: scores };
  const candidate = waitingById.get(best.id)!;
  const evidence = { decision: 'SUGGESTED' as const, score: best.score, amount: best.amount,
    currency: best.currency, reference: best.reference, createdAt: best.createdAt,
    expiresAt: best.expiresAt, provider: candidate.provider };
  return { decision: 'SUGGESTED', expectedPaymentId: best.id,
    candidates: scores.map(item => item.id === best.id ? { ...item, evidence } : item) };
}

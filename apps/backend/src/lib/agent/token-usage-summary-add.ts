// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Adding a turn's usage to a conversation's stored summary (token-usage-summary.ts).
import { cleanRecord } from './token-usage-db'

import type {
  AgentTokenUsageProviderTotal,
  AgentTokenUsageSummary,
  AgentTokenUsageTokens,
  ModelCallCostRollup,
} from './token-usage-db'

type TokenField = keyof AgentTokenUsageTokens

// A field neither side reported stays absent.
function addTokens(
  a: AgentTokenUsageTokens,
  b: AgentTokenUsageTokens,
  fields: readonly TokenField[],
): AgentTokenUsageTokens {
  return cleanRecord(
    Object.fromEntries(
      fields.map((field) => [
        field,
        a[field] === undefined && b[field] === undefined
          ? undefined
          : (a[field] ?? 0) + (b[field] ?? 0),
      ]),
    ),
  )
}

// Only a group with calls that carry their own price keeps these; without them, every call is
// one priced by its tokens.
function addCallCosts(
  a: AgentTokenUsageProviderTotal,
  b: AgentTokenUsageProviderTotal,
): ModelCallCostRollup {
  if (!a.nativeCallCount && !b.nativeCallCount) return {}
  const others = (row: AgentTokenUsageProviderTotal) =>
    row.nativeCallCount ? (row.otherCallCount ?? 0) : row.recordCount

  return {
    nativeCallCount: (a.nativeCallCount ?? 0) + (b.nativeCallCount ?? 0),
    pricedNativeCallCount: (a.pricedNativeCallCount ?? 0) + (b.pricedNativeCallCount ?? 0),
    nativeCostUsd: (a.nativeCostUsd ?? 0) + (b.nativeCostUsd ?? 0),
    otherCallCount: others(a) + others(b),
  }
}

/** `added` on top of `stored`, equal to summing the rows of both. */
export function addSummaries(
  stored: AgentTokenUsageSummary,
  added: AgentTokenUsageSummary,
  fields: readonly TokenField[],
): AgentTokenUsageSummary {
  const providers = new Map<string, AgentTokenUsageProviderTotal>()

  for (const next of [...stored.providers, ...added.providers]) {
    const key = JSON.stringify([next.provider, next.modelId])
    const known = providers.get(key)

    providers.set(
      key,
      known
        ? {
            ...known,
            ...addTokens(known, next, fields),
            recordCount: known.recordCount + next.recordCount,
            ...addCallCosts(known, next),
          }
        : next,
    )
  }

  return {
    ...addTokens(stored, added, fields),
    recordCount: stored.recordCount + added.recordCount,
    modelCallCount: stored.modelCallCount + added.modelCallCount,
    toolCallCount: stored.toolCallCount + added.toolCallCount,
    providers: [...providers.values()],
    lastRecordedAt: added.lastRecordedAt,
  }
}

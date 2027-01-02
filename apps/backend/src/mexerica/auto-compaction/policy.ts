import { isCompactCommandText } from '../idle-compaction/policy'

import { priceStepOf } from './price-steps'

import type { AutoCompaction } from './settings'
import type { SessionExecutionState } from '@/lib/claude-code-preview/runtime-execution-snapshot'
import type { ContextUsage } from '@/mexerica/context-usage'

export type CompactionTarget = {
  sessionId: string
  epoch: string
  revision: number
  usage: ContextUsage
}

export function eligibleCompactSnapshot(snapshot: SessionExecutionState | null) {
  if (
    snapshot?.schemaVersion !== 2 ||
    snapshot.state !== 'idle' ||
    snapshot.phase !== 'idle' ||
    !snapshot.actions?.send ||
    !snapshot.epoch ||
    snapshot.revision === undefined ||
    !snapshot.commands?.some(({ name }) => name === 'compact') ||
    !snapshot.contextUsage
  )
    return null

  return { epoch: snapshot.epoch, revision: snapshot.revision, usage: snapshot.contextUsage }
}

export function matchesCompactionTarget(target: CompactionTarget, snapshot: SessionExecutionState) {
  const ready = eligibleCompactSnapshot(snapshot)

  return (
    ready?.epoch === target.epoch &&
    ready.revision >= target.revision &&
    ready.usage.model === target.usage.model &&
    ready.usage.usedTokens === target.usage.usedTokens &&
    ready.usage.limitTokens === target.usage.limitTokens
  )
}

/** A saved limit always wins. On the default, stop short of a price step the window can reach. */
export function compactAtFor(settings: AutoCompaction, usage: ContextUsage) {
  const step = settings.automatic ? priceStepOf(usage.model) : undefined

  const reaches =
    step && (usage.limitTokens > step.above || (step.inclusive && usage.limitTokens === step.above))

  return reaches ? Math.min(settings.compactAtTokens, step.compactAt) : settings.compactAtTokens
}

export function compactionDecision(
  settings: AutoCompaction,
  usage: ContextUsage,
  lastTurnText?: string,
): 'compact' | 'rearm' | 'skip' {
  const compactAt = compactAtFor(settings, usage)

  if (usage.usedTokens < compactAt) return 'rearm'
  if (!settings.enabled || compactAt >= usage.limitTokens || isCompactCommandText(lastTurnText))
    return 'skip'

  return 'compact'
}

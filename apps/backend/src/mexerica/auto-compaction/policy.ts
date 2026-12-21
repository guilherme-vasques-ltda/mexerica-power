import { isCompactCommandText } from '../idle-compaction/policy'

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

export function compactionDecision(
  settings: AutoCompaction,
  usage: ContextUsage,
  lastTurnText?: string,
  attempted = false,
): 'compact' | 'rearm' | 'skip' {
  if (usage.usedTokens < settings.compactAtTokens) return 'rearm'
  if (
    !settings.enabled ||
    settings.compactAtTokens >= usage.limitTokens ||
    isCompactCommandText(lastTurnText) ||
    attempted
  )
    return 'skip'

  return 'compact'
}

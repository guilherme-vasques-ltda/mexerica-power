// One wake of the Director: skip when the person is in quiet hours or focus, look for news in
// code, take at most one decision with a model, leave one summary card and remember what it saw.
import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { utcDay } from '../ai-gateway-budget'
import { personTokensOn } from '../ai-gateway-store'

import { readTeamPlan } from './autopilot-gateway'
import { nextSkipScanAt } from './autopilot-settings-policy'
import { inQuietHours, localDay, MINUTE } from './brief-policy'
import { readPreferences } from './brief-store'
import { directorCandidates, isNew } from './director-gate'
import { directorQueue, queuedLine } from './director-queue'
import { buildSummary, rememberSeen, toLine, worthNotice } from './director-memory'
import { guardShare } from './director-policy'

import type { BriefPreferences } from './brief-policy'
import type { DirectorGateDeps, DirectorItem } from './director-gate'
import type {
  DirectorDoc,
  DirectorLine,
  DirectorOutcome,
  DirectorSkipReason,
  WakeResult,
} from './director-store'
import type { Scope } from './proposal-store'

import { liveDiagnose } from './director-diagnose'
import type { Diagnosis } from './director-diagnose'
export { liveDiagnose }

export type WakeDeps = {
  now: () => Date
  briefPrefs: (scope: Scope) => Promise<BriefPreferences>
  gate?: DirectorGateDeps
  diagnose: (
    scope: Scope,
    item: DirectorItem,
    doc: DirectorDoc,
    onPrompt: (tokens: number) => void,
    onDecision: () => void,
  ) => Promise<Diagnosis>
  /** Share of the day's included AI tokens already used, or null when it is not measured. */
  usageShare: (scope: Scope, now: Date) => Promise<number | null>
  plan: (teamId: string) => Promise<string>
}

export type WakeOutput = WakeResult & {
  resumedId?: string
  looked: number
  lines: DirectorLine[]
  tokens: number
  classificationCalls: number
  decisionChecks: number
}

async function liveUsageShare(scope: Scope, now: Date): Promise<number | null> {
  const limit = config.mexericaAiGateway.dailyTokensPerPerson

  if (!config.mexericaAiGateway.enabled || !limit) return null

  return (await personTokensOn(scope.userId, utcDay(now))) / limit
}

export const defaultWakeDeps: WakeDeps = {
  now: () => new Date(),
  briefPrefs: async (scope) => (await readPreferences(scope)).preferences,
  diagnose: liveDiagnose,
  usageShare: liveUsageShare,
  plan: readTeamPlan,
}

const countToday = (doc: DirectorDoc, field: 'modelWakesToday' | 'noticesToday', day: string) =>
  doc.day === day ? (doc[field] ?? 0) : 0

/** Why this wake may not call a model, or null when it may. */
async function modelBlock(
  doc: DirectorDoc,
  scope: Scope,
  day: string,
  now: Date,
  deps: WakeDeps,
): Promise<DirectorSkipReason | null> {
  if (countToday(doc, 'modelWakesToday', day) >= doc.settings.dailyModelWakeLimit)
    return 'daily_limit'
  const share = guardShare(doc.settings.limitGuard, await deps.plan(scope.teamId))

  if (share !== null) {
    const used = await deps.usageShare(scope, now).catch(() => null)

    if (used !== null && used >= share) return 'usage_limit'
  }

  return null
}

function decidedLine(item: DirectorItem, result: Diagnosis): DirectorLine | undefined {
  const proposal = result.proposals.find((entry) => entry.sessionId === item.sessionId)

  if (proposal) {
    if (proposal.id === result.resumedId)
      return {
        sessionId: item.sessionId,
        title: item.title,
        verdict: 'unblocked',
        reason: 'sent_auto',
      }

    return {
      sessionId: item.sessionId,
      title: item.title,
      verdict: 'needs_you',
      reason: proposal.verdict === 'nudge' ? 'proposal' : 'model_needs_you',
    }
  }
  if (result.finished) {
    return { sessionId: item.sessionId, title: item.title, verdict: 'finished', reason: 'checked' }
  }

  return undefined
}

async function decide(
  scope: Scope,
  doc: DirectorDoc,
  pick: DirectorItem | undefined,
  day: string,
  deps: WakeDeps,
) {
  const block = pick ? await modelBlock(doc, scope, day, deps.now(), deps) : null
  const state = {
    decided: undefined as DirectorLine | undefined,
    resumedId: undefined as string | undefined,
    usedModel: false,
    tokens: 0,
    classificationCalls: 0,
    decisionChecks: 0,
    failed: false,
    block,
  }

  if (!pick || block) return state
  try {
    const result = await deps.diagnose(
      scope,
      pick,
      doc,
      (estimate) => {
        state.tokens += estimate
        state.classificationCalls++
      },
      () => {
        state.decisionChecks++
      },
    )

    state.usedModel = result.checked > 0 && !result.noInference
    state.failed = state.usedModel && result.failed === result.checked
    state.decided = decidedLine(pick, result)
    state.resumedId = result.resumedId
    if (!state.decided && !result.checked && pick.reason === 'failed') state.decided = toLine(pick)
  } catch (error) {
    state.usedModel = state.tokens > 0
    state.failed = true
    if (error instanceof AppError && error.code.startsWith('berga_runtime_'))
      state.block = 'no_model'
    logError('mexerica.berga.director_decision_failed', error, { team_id: scope.teamId })
  }

  return state
}

function outcomeOf(failed: boolean, decided?: DirectorLine): DirectorOutcome {
  if (failed) return 'failed'

  return decided?.reason === 'proposal' ? 'proposed' : 'summarized'
}

function skipOf(block: DirectorSkipReason | null, failed: boolean) {
  if (block) return { skipReason: block }

  return failed ? { skipReason: 'error' as const } : {}
}

export async function runDirectorWake(
  scope: Scope,
  doc: DirectorDoc,
  input: { sweep: boolean },
  deps: WakeDeps = defaultWakeDeps,
): Promise<WakeOutput> {
  const now = deps.now()
  const prefs = await deps.briefPrefs(scope)
  const day = localDay(now, prefs.timeZone)
  const interval = doc.settings.intervalMinutes
  const base = {
    now,
    day,
    usedModel: false,
    noticed: false,
    looked: 0,
    lines: [],
    tokens: 0,
    classificationCalls: 0,
    decisionChecks: 0,
  }

  if (prefs.focus || inQuietHours(prefs, now)) {
    const skip = prefs.focus ? 'focus' : 'quiet_hours'

    return {
      ...base,
      counted: false,
      skipReason: skip,
      nextWakeAt: nextSkipScanAt(skip, prefs, interval, now, day),
    }
  }
  const nextWakeAt = new Date(now.getTime() + interval * MINUTE)
  const gate = await directorCandidates(
    scope,
    { now, focus: doc.settings.focus, seen: doc.seen ?? [], sweep: input.sweep },
    deps.gate,
  )

  if (!gate.fresh.length) {
    return { ...base, looked: gate.looked, counted: true, outcome: 'nothing_new', nextWakeAt }
  }
  const { pick, shown, afterCheck } = directorQueue(doc, gate.fresh, now, input.sweep)
  const {
    decided,
    usedModel,
    tokens,
    classificationCalls,
    decisionChecks,
    failed,
    block,
    resumedId,
  } = await decide(scope, doc, pick, day, deps)
  const lines = shown.map((item) => {
    if (decided && item === pick) return decided

    return item.ownPrivate ? queuedLine(item) : toLine(item)
  })
  const previous = new Map(doc.seen?.map((entry) => [entry.sessionId, entry]))
  const unresolved = shown.filter(
    (item, index) => lines[index]?.verdict === 'needs_you' && isNew(item, previous),
  )
  const notice =
    worthNotice(unresolved) && countToday(doc, 'noticesToday', day) < doc.settings.dailyNoticeLimit

  return {
    ...base,
    looked: gate.looked,
    resumedId,
    lines,
    tokens,
    classificationCalls,
    decisionChecks,
    usedModel,
    noticed: notice,
    counted: true,
    outcome: outcomeOf(failed, decided),
    ...skipOf(block, failed),
    deferred: block && !failed ? doc.deferred : afterCheck(!decided),
    // A wake makes one decision. Leave the other private tasks for the next wake.
    seen: rememberSeen(
      doc.seen ?? [],
      shown.filter((item) => !item.ownPrivate || (item === pick && !!decided)),
      now,
      doc.settings.compactionPercent,
    ),
    summary: buildSummary(lines, now, notice),
    nextWakeAt,
  }
}

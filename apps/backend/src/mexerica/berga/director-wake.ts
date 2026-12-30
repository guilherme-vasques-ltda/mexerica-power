// One wake of the Director: skip when the person is in quiet hours or focus, look for news in
// code, take at most one decision with a model, leave one summary card and remember what it saw.
import { config } from '@/config'
import { logError } from '@/lib/observability'

import { utcDay } from '../ai-gateway-budget'
import { personTokensOn } from '../ai-gateway-store'

import { runAutopilotDiagnostic } from './autopilot'
import { readTeamPlan } from './autopilot-gateway'
import { listEnabledAutopilotRules } from './autopilot-rules-store'
import { nextSkipScanAt } from './autopilot-settings-policy'
import { inQuietHours, localDay, MINUTE } from './brief-policy'
import { readPreferences } from './brief-store'
import {
  rememberEvaluation,
  selectDirectorEvaluation,
  stillAllowsDirectorEvaluation,
} from './director-evaluation'
import { directorCandidates } from './director-gate'
import { activeLessons } from './decision/learn'
import { lessonRules } from './director-lessons-policy'
import {
  buildSummary,
  estimateTokens,
  rememberSeen,
  summaryLines,
  worthNotice,
} from './director-memory'
import { classifyWithChain } from './director-model'
import { guardShare, roleText, wakeText } from './director-policy'

import type { AutopilotDiagnoseResult } from './autopilot'
import type { DiagnosticCandidate, GroundedCandidate } from './autopilot-gate'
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

export type WakeDeps = {
  now: () => Date
  briefPrefs: (scope: Scope) => Promise<BriefPreferences>
  gate?: DirectorGateDeps
  select: typeof selectDirectorEvaluation
  diagnose: (
    scope: Scope,
    item: DirectorItem,
    doc: DirectorDoc,
    onPrompt: (tokens: number) => void,
    candidate: GroundedCandidate,
  ) => Promise<AutopilotDiagnoseResult>
  /** Share of the day's included AI tokens already used, or null when it is not measured. */
  usageShare: (scope: Scope, now: Date) => Promise<number | null>
  plan: (teamId: string) => Promise<string>
}

export type WakeOutput = WakeResult & { looked: number; lines: DirectorLine[]; tokens: number }

/** The stalled-task check, narrowed to the one task the Director chose, on its own model chain. */
async function liveDiagnose(
  scope: Scope,
  item: DirectorItem,
  doc: DirectorDoc,
  onPrompt: (tokens: number) => void,
  candidate: GroundedCandidate,
): Promise<AutopilotDiagnoseResult> {
  const { settings } = doc
  const chain = classifyWithChain(settings.models, `${wakeText(settings)}\n\n${roleText(settings)}`)
  const lessons = lessonRules(await activeLessons(scope, doc.lessons ?? []), item)

  return runAutopilotDiagnostic(scope, settings.locale, {
    selectedCandidate: candidate,
    stillAllowed: () => stillAllowsDirectorEvaluation(scope, doc),
    store: { listRules: async (s) => [...(await listEnabledAutopilotRules(s)), ...lessons] },
    classify: (s, candidate: DiagnosticCandidate, locale, options) => {
      onPrompt(estimateTokens(JSON.stringify(candidate.excerpt), roleText(settings)))

      return chain(s, candidate, locale, options)
    },
  })
}

async function liveUsageShare(scope: Scope, now: Date): Promise<number | null> {
  const limit = config.mexericaAiGateway.dailyTokensPerPerson

  if (!config.mexericaAiGateway.enabled || !limit) return null

  return (await personTokensOn(scope.userId, utcDay(now))) / limit
}

export const defaultWakeDeps: WakeDeps = {
  now: () => new Date(),
  briefPrefs: async (scope) => (await readPreferences(scope)).preferences,
  select: selectDirectorEvaluation,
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

function decidedLine(
  item: DirectorItem,
  result: AutopilotDiagnoseResult,
): DirectorLine | undefined {
  const proposal = result.proposals.find((entry) => entry.sessionId === item.sessionId)

  if (proposal) {
    return {
      sessionId: item.sessionId,
      title: item.title,
      verdict: proposal.verdict === 'nudge' ? 'unblocked' : 'needs_you',
      reason: proposal.verdict === 'nudge' ? 'proposal' : 'model_needs_you',
    }
  }
  if (result.checked > 0 && result.failed === 0) {
    return { sessionId: item.sessionId, title: item.title, verdict: 'finished', reason: 'checked' }
  }

  return undefined
}

async function decide(
  scope: Scope,
  doc: DirectorDoc,
  shown: readonly DirectorItem[],
  day: string,
  deps: WakeDeps,
) {
  const candidate = shown.length ? await deps.select(scope, shown, doc, deps.now()) : undefined
  const pick = shown.find((item) => item.sessionId === candidate?.sessionId)
  const block = pick ? await modelBlock(doc, scope, day, deps.now(), deps) : null
  const state = {
    decided: undefined as DirectorLine | undefined,
    usedModel: false,
    tokens: 0,
    failed: false,
    block,
    evaluations: undefined as DirectorDoc['evaluations'],
  }

  if (!candidate || !pick || block) return state
  try {
    const result = await deps.diagnose(
      scope,
      pick,
      doc,
      (estimate) => {
        state.tokens += estimate
        state.usedModel = true
      },
      candidate,
    )

    state.usedModel ||= result.checked > 0
    state.failed = result.failed > 0 && result.failed === result.checked
    if (result.checked > 0)
      state.evaluations = rememberEvaluation(doc, candidate, deps.now(), state.failed)
    state.decided = decidedLine(pick, result)
  } catch (error) {
    state.failed = true
    state.evaluations = rememberEvaluation(doc, candidate, deps.now(), true)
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
  const base = { now, day, usedModel: false, noticed: false, looked: 0, lines: [], tokens: 0 }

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

  const { decided, usedModel, tokens, failed, block, evaluations } = await decide(
    scope,
    doc,
    gate.privateStalls,
    day,
    deps,
  )

  if (!gate.fresh.length && !decided && !failed && !block && !usedModel)
    return { ...base, looked: gate.looked, counted: true, outcome: 'nothing_new', nextWakeAt }
  const shown = gate.fresh.slice(0, 5)

  if (decided && !shown.some((item) => item.sessionId === decided.sessionId)) {
    const item = gate.privateStalls.find(({ sessionId }) => sessionId === decided.sessionId)

    if (item) shown.splice(4, 1, item)
  }
  const lines = summaryLines(shown, decided)
  const notice =
    worthNotice(shown) && countToday(doc, 'noticesToday', day) < doc.settings.dailyNoticeLimit

  return {
    ...base,
    looked: gate.looked,
    lines,
    tokens,
    usedModel,
    noticed: notice,
    counted: true,
    outcome: failed || lines.length ? outcomeOf(failed, decided) : 'nothing_new',
    ...skipOf(block, failed),
    seen: rememberSeen(doc.seen ?? [], shown, now, doc.settings.compactionPercent),
    ...(evaluations ? { evaluations } : {}),
    ...(lines.length ? { summary: buildSummary(lines, now, notice) } : {}),
    nextWakeAt,
  }
}

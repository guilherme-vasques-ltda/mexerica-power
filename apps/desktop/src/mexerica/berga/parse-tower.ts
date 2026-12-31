import { parseLoopProposal, parseProposal } from './parse-proposal.ts'
import { parseCeiling, parseRoute } from './parse-choice.ts'
import { parseOutcome, parseReviewer } from './parse-outcome.ts'
import { isRaw, list, optional, present, strings, text } from './parse-raw.ts'
import { parseStepDependencies } from './parse-step-dependencies.ts'
import { parseUntil } from './parse-until.ts'
import { withRowExtras } from './parse-tower-row.ts'
import { AUTONOMY_ID, AUTONOMY_READS, AUTONOMY_STATUSES, TOWER_STATUSES } from './types.ts'

import type { Raw } from './parse-raw.ts'
import type {
  Autonomy,
  AutonomyLearning,
  AutonomyRule,
  BergaBot,
  BergaRequest,
  TowerItem,
  TowerPage,
} from './types.ts'

export function parseTowerItem(raw: Raw): TowerItem | null {
  const sessionId = text(raw.sessionId)

  if (!sessionId) return null
  const status = TOWER_STATUSES.find((value) => value === raw.status) ?? 'unknown'
  const delivery = (['queued', 'delivered', 'failed', 'dropped'] as const).find(
    (value) => value === raw.reportDelivery,
  )
  const item: TowerItem = {
    sessionId,
    title: text(raw.title) ?? '',
    source: raw.source === 'bot' ? 'bot' : 'task',
    status,
    updatedAt: text(raw.updatedAt) ?? '',
    owned: raw.owned === true,
    ...(delivery ? { reportDelivery: delivery } : {}),
  }

  return optional(withRowExtras(item, raw), raw, [
    'botId',
    'botName',
    'parentSessionId',
    'questionId',
    'summary',
    'reportedAt',
    'runtime',
    'provider',
    'model',
  ])
}

function parsePause(value: unknown, id: string): BergaRequest['pause'] {
  if (!isRaw(value) || value.id !== id) return
  const {
    revision,
    state,
    pendingCount,
    startingCount,
    runningCount,
    waitingCount,
    uncertainCount,
  } = value

  if (state !== 'running' && state !== 'pausing' && state !== 'paused') return

  if (
    !count(revision) ||
    !count(pendingCount) ||
    !count(startingCount) ||
    !count(runningCount) ||
    !count(waitingCount) ||
    !count(uncertainCount)
  )
    return

  return {
    id,
    revision,
    state,
    pendingCount,
    startingCount,
    runningCount,
    waitingCount,
    uncertainCount,
  }
}

function parseRequest(raw: Raw, enabled: boolean): BergaRequest | null {
  const requestId = text(raw.id)

  if (!requestId) return null
  const pause = enabled && raw.status === 'running' ? parsePause(raw.pause, requestId) : undefined

  return {
    ...(pause ? { pause } : {}),
    id: requestId,
    title: text(raw.title) ?? '',
    status: text(raw.status) ?? '',
    createdAt: text(raw.createdAt) ?? '',
    originSessionId: text(raw.originSessionId) ?? '',
    canStop: raw.canStop === true,
    ...(raw.canInspectAdjustments === true ? { canInspectAdjustments: true } : {}),
    steps: list(raw.steps).map((step) => {
      const outcome = parseOutcome(step.outcome)
      const until = parseUntil(step.until)
      const reviewer = parseReviewer(step.reviewer)

      return optional(
        {
          ...parseStepDependencies(
            step,
            raw.status === 'running' && (!pause || pause.state === 'running'),
          ),
          botId: text(step.botId) ?? '',
          ...parseRoute(step.route),
          ...parseCeiling(step.ceiling, step.status),
          ...(step.reasonCode === 'stalled_after_retry' || step.reasonCode === 'missing_outcome'
            ? { reasonCode: step.reasonCode }
            : {}),
          ...(outcome ? { outcome } : {}),
          ...(reviewer ? { reviewer } : {}),
          ...(until ? { until } : {}),
          ...(step.held === true ? { held: true } : {}),
          ...(raw.status === 'running' &&
          step.status === 'running' &&
          step.usageHeld === true &&
          !outcome
            ? { usageHeld: true as const }
            : {}),
          title: text(step.title) ?? '',
          status: text(step.status) ?? '',
        },
        step,
        ['sessionId', 'reason'],
      )
    }),
  }
}

export function parseBot(raw: Raw): BergaBot | null {
  const botId = text(raw.botId)

  if (!botId) return null
  const group = raw.access === 'group'
  const join = isRaw(raw.meetingJoin) ? raw.meetingJoin : null
  const status = join?.status
  const meetingJoin: BergaBot['meetingJoin'] =
    !group &&
    raw.owned === true &&
    (status === 'team' ||
      status === 'managed' ||
      status === 'paused' ||
      status === 'key_rejected' ||
      status === 'not_configured' ||
      status === 'unknown')
      ? {
          status,
          ...(typeof join?.chat === 'string' && (status === 'team' || status === 'managed')
            ? { chat: join.chat }
            : {}),
        }
      : undefined
  const bot: BergaBot = {
    botId,
    name: text(raw.name) ?? '',
    summary: text(raw.summary) ?? '',
    ready: raw.ready === true,
    busy: raw.busy === true,
    capabilities: strings(raw.capabilities),
    ...(raw.access === 'delegate' || group ? { access: group ? 'group' : 'delegate' } : {}),
    ...(typeof raw.owned === 'boolean' ? { owned: raw.owned } : {}),
    ...(meetingJoin ? { meetingJoin } : {}),
  }

  // A teammate's machine and rule are never shown, even if a server sent them.
  return optional(
    bot,
    raw,
    group
      ? ['unavailable', 'checkedAt']
      : [
          'runtimeId',
          'runtime',
          'provider',
          'model',
          'unavailable',
          'resetsAt',
          'rule',
          'checkedAt',
        ],
  )
}

function parseCriterion(raw: Raw, status: AutonomyRule['status']) {
  if (raw.kind === 'read') {
    const tool = AUTONOMY_READS.find((entry) => entry === raw.tool)

    return tool ? ({ kind: 'read', tool } as const) : null
  }
  const target = text(raw.target)

  if (raw.kind !== 'handoff' || !target?.trim()) return null
  const handoff = { kind: 'handoff', target } as const

  // History omits private text. Never enable an incomplete suggestion, but keep revocation available.
  if (status !== 'suggested' && status !== 'active') return handoff
  const title = text(raw.title)
  const prompt = text(raw.prompt)

  if (!title?.trim() || !prompt?.trim()) return status === 'active' ? handoff : null

  return { ...handoff, title, prompt }
}

function approvalDates(value: unknown) {
  return strings(value)
    .filter((at) => Number.isFinite(Date.parse(at)))
    .slice(-5)
}

function count(value: unknown, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max
}

function parseRule(raw: Raw): AutonomyRule | null {
  const id = text(raw.id)
  const status = AUTONOMY_STATUSES.find((entry) => entry === raw.status)
  const origin = text(raw.origin)
  const originSessionId = text(raw.originSessionId)
  const { revision, uses } = raw

  if (!id || !AUTONOMY_ID.test(id) || !status) return null
  if (!origin?.trim() || !originSessionId?.trim()) return null
  if (!count(revision) || !count(uses, 10)) return null

  const approvedAt = approvalDates(raw.approvedAt)

  if (status === 'suggested' && approvedAt.length !== 5) return null
  const common = optional(
    { id, revision, status, origin, originSessionId, uses, approvedAt },
    raw,
    ['activatedAt', 'expiresAt', 'lastUsedAt', 'lastRequestId', 'changedAt'],
  )

  const criterion = parseCriterion(raw, status)

  return criterion ? { ...common, ...criterion } : null
}

function parseLearning(raw: Raw): AutonomyLearning | null {
  const id = text(raw.id)
  const origin = text(raw.origin)
  const originSessionId = text(raw.originSessionId)

  if (!id || !AUTONOMY_ID.test(id)) return null
  if (!origin?.trim() || !originSessionId?.trim()) return null
  // Like history, it never carries the private text.
  const criterion = parseCriterion(raw, 'revoked')
  const common = { id, origin, originSessionId, approvedAt: approvalDates(raw.approvedAt) }

  return criterion ? { ...optional(common, raw, ['changedAt']), ...criterion } : null
}

function parseAutonomy(raw: unknown): Autonomy | undefined {
  if (!isRaw(raw) || !Array.isArray(raw.rules) || raw.maxUses !== 10 || raw.days !== 30)
    return undefined

  return {
    rules: list(raw.rules).map(parseRule).filter(present),
    maxUses: raw.maxUses,
    days: raw.days,
    ...(Array.isArray(raw.learning)
      ? { learning: list(raw.learning).map(parseLearning).filter(present) }
      : {}),
    ...(Array.isArray(raw.originIds) ? { originIds: strings(raw.originIds) } : {}),
  }
}

export function parseTower(value: unknown): TowerPage {
  if (!isRaw(value) || !Array.isArray(value.items)) throw new Error('Invalid tower')

  const autonomy = parseAutonomy(value.autonomy)

  return {
    ...(autonomy && { autonomy }),
    items: list(value.items).map(parseTowerItem).filter(present),
    nextCursor: text(value.nextCursor) ?? null,
    requests: list(value.requests)
      .map((raw) => parseRequest(raw, value.requestPause === 1))
      .filter(present),
    bots: list(value.bots).map(parseBot).filter(present),
    proposals: [
      ...list(value.proposals).map(parseProposal).filter(present),
      ...list(value.loopProposals).map(parseLoopProposal).filter(present),
    ],
    asOf: text(value.asOf) ?? '',
  }
}

export { parseAttention } from './parse-attention.ts'

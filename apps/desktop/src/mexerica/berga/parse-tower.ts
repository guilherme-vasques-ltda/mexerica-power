import { isRaw, list, optional, present, strings, text } from './parse-raw.ts'
import { TOWER_STATUSES } from './types.ts'

import type { Raw } from './parse-raw.ts'
import type { BergaBot, BergaProposal, BergaRequest, TowerItem, TowerPage } from './types.ts'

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

  return optional(item, raw, [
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

function parseRequest(raw: Raw): BergaRequest | null {
  const requestId = text(raw.id)

  if (!requestId) return null

  return {
    id: requestId,
    title: text(raw.title) ?? '',
    status: text(raw.status) ?? '',
    createdAt: text(raw.createdAt) ?? '',
    originSessionId: text(raw.originSessionId) ?? '',
    canStop: raw.canStop === true,
    steps: list(raw.steps).map((step) =>
      optional(
        {
          botId: text(step.botId) ?? '',
          ...(isRaw(step.route) && text(step.route.reason)
            ? { routingReason: text(step.route.reason) }
            : {}),
          title: text(step.title) ?? '',
          status: text(step.status) ?? '',
        },
        step,
        ['sessionId', 'reason'],
      ),
    ),
  }
}

export function parseBot(raw: Raw): BergaBot | null {
  const botId = text(raw.botId)

  if (!botId) return null
  const group = raw.access === 'group'
  const bot: BergaBot = {
    botId,
    name: text(raw.name) ?? '',
    summary: text(raw.summary) ?? '',
    ready: raw.ready === true,
    busy: raw.busy === true,
    capabilities: strings(raw.capabilities),
    ...(raw.access === 'delegate' || group ? { access: group ? 'group' : 'delegate' } : {}),
    ...(typeof raw.owned === 'boolean' ? { owned: raw.owned } : {}),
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

function parseProposal(raw: Raw): BergaProposal | null {
  const proposalId = text(raw.id)

  if (!proposalId) return null
  const proposal: BergaProposal = {
    id: proposalId,
    name: text(raw.name) ?? '',
    role: text(raw.role) ?? '',
    createdAt: text(raw.createdAt) ?? '',
    ...(raw.kind === 'bot' || raw.kind === 'handoff'
      ? { kind: raw.kind === 'bot' ? 'bot' : 'handoff' }
      : {}),
  }

  return optional(proposal, raw, ['botId', 'originSessionId'])
}

export function parseTower(value: unknown): TowerPage {
  if (!isRaw(value) || !Array.isArray(value.items)) throw new Error('Invalid tower')

  return {
    items: list(value.items).map(parseTowerItem).filter(present),
    nextCursor: text(value.nextCursor) ?? null,
    requests: list(value.requests).map(parseRequest).filter(present),
    bots: list(value.bots).map(parseBot).filter(present),
    proposals: list(value.proposals).map(parseProposal).filter(present),
    asOf: text(value.asOf) ?? '',
  }
}

import { createHash } from 'node:crypto'

import { db } from '@/lib/db'

import type { Scope } from './proposal-store'

export const DAY = 86_400_000
export const SAMPLES = 5
export const LIMITS = { days: 30, maxUses: 10 }
export const WINDOW = LIMITS.days * DAY

export type BergaRead = Scope & {
  originSessionId: string
  kind: 'read'
  tool: 'berga_overview' | 'berga_directory' | 'list_agent_runtimes'
}
export type BergaHandoff = Scope & {
  originSessionId: string
  kind: 'handoff'
  originChannelId?: string
  botId: string
  title: string
  prompt: string
}
export type Criterion = BergaRead | BergaHandoff
type Status = 'learning' | 'suggested' | 'active' | 'expired' | 'exhausted' | 'revoked' | 'paused'
export type Rule = Scope & {
  _id: string
  originSessionId: string
  origin: string
  target?: string
  fingerprint: string
  kind: Criterion['kind']
  tool?: BergaRead['tool']
  botId?: string
  originChannelId?: string
  // Only a suggested or enabled handoff needs to display the exact text to its owner.
  example?: { title: string; prompt: string }
  status: Status
  revision: number
  approvedAt: Date[]
  seen: string[]
  usedEvents: string[]
  activatedAt?: Date
  expiresAt?: Date
  uses: number
  lastUsedAt?: Date
  lastRequestId?: string
  updatedAt: Date
  purgeAt: Date
}
export const rules = () => db().collection<Rule>('mexerica_berga_autonomy')
export const digest = (fields: unknown[]) =>
  createHash('sha256').update(JSON.stringify(fields)).digest('hex')

export const owner = (scope: Scope) => ({ teamId: scope.teamId, userId: scope.userId })

export function criterionId(input: Criterion) {
  const operation =
    input.kind === 'read'
      ? [input.tool]
      : [input.originChannelId, input.botId, input.title, input.prompt]

  return digest([input.teamId, input.userId, input.originSessionId, input.kind, ...operation])
}

export async function setupAutonomy() {
  await rules().createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0 })
  await rules().createIndex({ teamId: 1, userId: 1, status: 1, updatedAt: -1 })
}

export function remainingStatus(rule: Rule, now: Date): Status {
  if (
    rule.status === 'suggested' &&
    rule.approvedAt.filter((at) => at.getTime() > now.getTime() - WINDOW).length < SAMPLES
  )
    return 'learning'
  if (rule.status !== 'active') return rule.status
  if (!rule.expiresAt || rule.expiresAt <= now) return 'expired'
  if (rule.uses >= LIMITS.maxUses) return 'exhausted'

  return 'active'
}

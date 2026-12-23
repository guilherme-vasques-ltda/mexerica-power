import { createHash } from 'node:crypto'

import { z } from 'zod'

export type Scope = {
  teamId: string
  userId: string
  botId: string
  sessionId: string
  action: 'plugin_status'
  planId: string
  planStructure: string
  destination: string
  connectionVersion: string
  permit: string
  ownerRevision: string
  policyRevision: string
}

export type Answer = 'once' | 'sevenDays' | 'deny'
export const MAX_CONSENT_USES = 128
export type Receipt = {
  _id: string
  scopeKey: string
  scope: Scope
  requestKey: string
  version: number
  openedAt: number
  offeredRevision: string
  waitUntil: number
  deleteAt: Date
  answer?: Answer
  decidedAt?: number
  expiresAt?: number
  activeKey?: string
  cancelledAt?: number
  revokedAt?: number
  uses: {
    key: string
    turn?: string
    reservedUntil?: number
    startedAt?: number
    planRevision: string
    releasedAt?: number
    releasedRevision?: string
  }[]
}

export type Ledger = {
  insert(row: Receipt): Promise<boolean>
  get(id: string): Promise<Receipt | null>
  standing(filter: {
    teamId: string
    userId: string
    botId: string
    now: number
    scopeKey?: string
  }): Promise<Receipt[]>
  byUse(key: string): Promise<Receipt | null>
  reservedIn(turn: string, now: number): Promise<Receipt[]>
  clearInactive(scopeKey: string, now: number): Promise<void>
  replace(before: Receipt, after: Receipt): Promise<boolean>
}

export const digest = (parts: string[]) =>
  createHash('sha256').update(JSON.stringify(parts)).digest('hex')

const waitId = z.string().uuid()

export const validWait = (id: unknown) => waitId.safeParse(id).success

export function validConsent(row: Receipt, now: number) {
  return (
    row.cancelledAt === undefined &&
    row.revokedAt === undefined &&
    row.decidedAt !== undefined &&
    row.decidedAt <= now &&
    row.expiresAt !== undefined &&
    now < row.expiresAt &&
    (row.answer === 'sevenDays' || row.answer === 'once')
  )
}

export async function transition(
  ledger: Ledger,
  id: string,
  change: (row: Receipt) => Receipt | undefined,
) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const before = await ledger.get(id)
    const after = before && change(before)

    if (!before || !after) return false
    if (await ledger.replace(before, { ...after, version: before.version + 1 })) return true
  }

  return false
}

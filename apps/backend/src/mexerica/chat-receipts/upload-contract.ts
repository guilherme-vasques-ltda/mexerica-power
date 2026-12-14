import { createHmac } from 'node:crypto'

import { canonicalize } from '@/lib/journal/canonical'

export type UploadScope = { account: string; owner: string; team: string; conversation: string }
type Intent = { length: number; sha256: string }
type Access = {
  member: boolean
  conversation: boolean
  accountActive: boolean
  teamActive: boolean
  signedIn: boolean
}
type Capability = {
  client?: number
  server?: number
  signedChecksum: boolean
  verifiedRead: boolean
}
type Part = {
  scope: UploadScope
  key: string
  group: string
  part: string
  intent: Intent
  expiresAt: number
  phase: 'pending' | 'uncertain' | 'confirmed' | 'cancelled'
  attempts: number
  ticketUntil?: number
  messageAccepted?: boolean
}
type Call = Pick<Part, 'scope' | 'key' | 'group' | 'part'> & {
  now: number
  caps: Capability
  access: Access
}

const maxTicketMs = 15 * 60_000
const maxAttemptsPerPart = 3

export function fingerprintUploadIntent(
  scope: UploadScope,
  uploadId: string,
  intent: Intent,
  key: Buffer,
  version: number,
) {
  const { account, owner, team, conversation } = scope
  const purpose = 'mep725/upload/v1'
  const scopedKey = createHmac('sha256', key).update(purpose).digest()

  return createHmac('sha256', scopedKey)
    .update(
      canonicalize([
        purpose,
        version,
        account,
        owner,
        team,
        conversation,
        uploadId,
        intent.length,
        intent.sha256,
      ]),
    )
    .digest('hex')
}

function sameScope(a: UploadScope, b: UploadScope) {
  return (
    a.account === b.account &&
    a.owner === b.owner &&
    a.team === b.team &&
    a.conversation === b.conversation
  )
}

function currentlyAllowed(access: Access) {
  return (
    access.member &&
    access.conversation &&
    access.accountActive &&
    access.teamActive &&
    access.signedIn
  )
}

export function compareUploadIntent(
  existing: Part,
  scope: UploadScope,
  key: string,
  proposed: Intent,
) {
  if (!sameScope(existing.scope, scope) || existing.key !== key) return 'not_found'

  return existing.intent.length === proposed.length && existing.intent.sha256 === proposed.sha256
    ? 'same'
    : 'conflict'
}

export function uploadDecision(existing: Part, call: Call) {
  const { caps, access, now } = call
  const { group, part } = existing

  if (
    !currentlyAllowed(access) ||
    !sameScope(existing.scope, call.scope) ||
    existing.key !== call.key ||
    group !== call.group ||
    part !== call.part ||
    existing.phase === 'cancelled'
  )
    return { status: 'not_found' as const }
  if (caps.client !== 1 || caps.server !== 1 || !caps.signedChecksum || !caps.verifiedRead)
    return { status: 'unsupported' as const }
  if (now >= existing.expiresAt) {
    return { status: existing.messageAccepted ? 'expired_after_acceptance' : 'expired' } as const
  }
  if (existing.phase === 'confirmed') return { status: 'confirmed' as const, group, part }
  if (existing.phase === 'uncertain' || (existing.ticketUntil ?? 0) > now)
    return { status: 'verify_only' as const }
  if (existing.attempts >= maxAttemptsPerPart) return { status: 'limited' as const }

  return {
    status: 'sign_once' as const,
    group,
    part,
    ttlMs: Math.min(maxTicketMs, existing.expiresAt - now),
  }
}

export function confirmUpload(
  existing: Part,
  proof: Partial<Intent> | null,
  access: Access,
  now: number,
) {
  if (!currentlyAllowed(access) || existing.phase === 'cancelled') return 'not_found'
  if (now >= existing.expiresAt) return 'expired'
  if (existing.phase === 'confirmed') return 'confirmed'

  return proof?.length === existing.intent.length && proof?.sha256 === existing.intent.sha256
    ? 'confirmed'
    : 'uncertain'
}

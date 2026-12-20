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
export type UploadPart = {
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
export type UploadCall = Pick<UploadPart, 'scope' | 'key' | 'group' | 'part'> & {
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
  existing: UploadPart,
  scope: UploadScope,
  key: string,
  proposed: Intent,
) {
  if (!sameScope(existing.scope, scope) || existing.key !== key) return 'not_found'

  return existing.intent.length === proposed.length && existing.intent.sha256 === proposed.sha256
    ? 'same'
    : 'conflict'
}

function canAccess(existing: UploadPart, call: UploadCall) {
  return (
    currentlyAllowed(call.access) &&
    sameScope(existing.scope, call.scope) &&
    existing.key === call.key &&
    existing.group === call.group &&
    existing.part === call.part &&
    existing.phase !== 'cancelled'
  )
}

function supported(caps: Capability) {
  return caps.client === 1 && caps.server === 1 && caps.signedChecksum && caps.verifiedRead
}

export function uploadCompatibility(
  advertised: { uploadResume?: unknown; conditionalWrite?: unknown; checksumReceipt?: unknown },
  capable: boolean,
) {
  if (!capable) return 'legacy'

  return advertised.uploadResume === 1 &&
    advertised.conditionalWrite === true &&
    advertised.checksumReceipt === true
    ? 'resume'
    : 'verify_only'
}

export function uploadDecision(existing: UploadPart, call: UploadCall) {
  const { caps, now } = call
  const { group, part } = existing

  if (!canAccess(existing, call)) return { status: 'not_found' as const }
  if (!supported(caps)) return { status: 'unsupported' as const }
  if (now >= existing.expiresAt) {
    return { status: existing.messageAccepted ? 'expired_after_acceptance' : 'expired' } as const
  }
  if (existing.phase === 'confirmed') return { status: 'confirmed' as const, group, part }
  if (
    existing.messageAccepted ||
    existing.phase === 'uncertain' ||
    existing.ticketUntil !== undefined
  )
    return { status: 'verify_only' as const }
  if (existing.attempts >= maxAttemptsPerPart) return { status: 'limited' as const }

  return {
    status: 'sign_once' as const,
    group,
    part,
    ttlMs: Math.min(maxTicketMs, existing.expiresAt - now),
  }
}

type TicketReservation = { attempts: number; ticketUntil: number }
export type UploadTicketClaim = (
  expected: {
    'scope.account': string
    'scope.owner': string
    'scope.team': string
    'scope.conversation': string
    key: string
    group: string
    part: string
    attempts: number
    expiresAt: number
    phase: 'pending'
    ticketUntil: { $exists: false }
    messageAccepted: { $ne: true }
  },
  next: TicketReservation,
) => Promise<UploadPart | null>

export async function reserveUploadTicket(
  existing: UploadPart,
  call: UploadCall,
  claim: UploadTicketClaim,
) {
  const decision = uploadDecision(existing, call)

  if (decision.status !== 'sign_once' || existing.messageAccepted) return null
  const { account, owner, team, conversation } = existing.scope

  return await claim(
    {
      'scope.account': account,
      'scope.owner': owner,
      'scope.team': team,
      'scope.conversation': conversation,
      key: existing.key,
      group: existing.group,
      part: existing.part,
      attempts: existing.attempts,
      expiresAt: existing.expiresAt,
      phase: 'pending',
      ticketUntil: { $exists: false },
      messageAccepted: { $ne: true },
    },
    { attempts: existing.attempts + 1, ticketUntil: call.now + decision.ttlMs },
  )
}

export function confirmUpload(
  existing: UploadPart,
  call: UploadCall,
  proof: Partial<Intent> | null,
) {
  if (!canAccess(existing, call)) return 'not_found'
  if (!supported(call.caps)) return 'unsupported'
  if (call.now >= existing.expiresAt) return 'expired'
  if (existing.phase === 'confirmed') return 'confirmed'

  return proof?.length === existing.intent.length && proof?.sha256 === existing.intent.sha256
    ? 'confirmed'
    : 'uncertain'
}

type TicketObservation = { ticketAttempt: number; observedAt: number } & (
  { type: 'absent' | 'unverified' } | ({ type: 'present' } & Partial<Intent>)
)

export function resolveUploadTicket(
  existing: UploadPart,
  call: UploadCall,
  proof: TicketObservation,
): UploadPart | null {
  if (
    !canAccess(existing, call) ||
    !supported(call.caps) ||
    call.now >= existing.expiresAt ||
    existing.ticketUntil === undefined ||
    existing.phase === 'confirmed' ||
    proof.ticketAttempt !== existing.attempts ||
    !Number.isFinite(proof.observedAt) ||
    proof.observedAt > call.now
  )
    return null
  if (proof.type === 'present') {
    return confirmUpload(existing, call, proof) === 'confirmed'
      ? { ...existing, phase: 'confirmed' }
      : null
  }
  if (
    proof.type !== 'absent' ||
    proof.observedAt < existing.ticketUntil ||
    existing.messageAccepted
  )
    return null
  const { ticketUntil: _, ...cleared } = existing

  return { ...cleared, phase: 'pending' }
}

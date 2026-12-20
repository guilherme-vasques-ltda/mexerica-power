// Desktop main only. Keep one slot per controller and revoke it on every generation change.
import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import {
  APPROVAL_TTL_MS,
  isActionIntent,
  isExecutionMode,
  isApprovalChallenge,
  isSessionCommand,
  type ActionIntent,
  type ApprovalChallenge,
  type ApprovalLock,
  type ApprovalResponse,
} from './v1.2.ts'

// Sort JSON object keys recursively. Preserve array order, case and every byte of typed text.
function digest(key: Uint8Array, value: unknown): string {
  const json = JSON.stringify(value, (_, field) =>
    field && typeof field === 'object' && !Array.isArray(field)
      ? Object.fromEntries(
          Object.keys(field)
            .sort()
            .map((key) => [key, field[key]]),
        )
      : field,
  )
  return createHmac('sha256', key).update(json).digest('hex')
}

function targetIdentity(intent: ActionIntent) {
  const { snapshotId: _, ...identity } = intent.target
  return { identity, browser: intent.browser }
}

type Pending = {
  challenge: ApprovalChallenge
  grantHash: string
  snapshotId: string
  approved: boolean
}
type Rejection = 'approval_invalid' | 'approval_expired'

export function createApprovalSlot(now: () => number = Date.now) {
  // A renderer that sees a digest must not be able to guess short typed values offline.
  const key = randomBytes(32)
  const hash = (value: unknown) => digest(key, value)
  let pending: Pending | undefined

  function issue(
    intent: ActionIntent,
    redactedSummary: string,
    lock?: ApprovalLock,
  ): ApprovalChallenge {
    pending = undefined
    if (!isActionIntent(intent) || !isExecutionMode(intent.grant.mode))
      throw new TypeError('Invalid intent')
    const issuedAt = now()
    const { sessionId, generation } = intent.grant
    const { windowId, appPid, snapshotId } = intent.target
    const challenge: ApprovalChallenge = {
      sessionId,
      generation,
      windowId,
      appPid,
      ticketId: randomUUID(),
      requestId: intent.requestId,
      action: intent.action,
      argsHash: hash(intent.args),
      targetHash: hash(targetIdentity(intent)),
      issuedAt,
      expiresAt: issuedAt + APPROVAL_TTL_MS,
      decision: 'pending',
      redactedSummary,
      ...(lock ? { lock } : {}),
    }
    if (!isApprovalChallenge(challenge)) throw new TypeError('Invalid challenge')
    pending = { challenge, grantHash: hash(intent.grant), snapshotId, approved: false }
    return { ...challenge }
  }

  function expired(c: ApprovalChallenge) {
    const time = now()
    return !Number.isSafeInteger(time) || time < c.issuedAt || time >= c.expiresAt
  }

  function respond(response: ApprovalResponse): Rejection | 'denied' | 'reobserve' {
    if (
      !pending ||
      pending.approved ||
      !isSessionCommand(response) ||
      response.type !== 'respondApproval'
    )
      return 'approval_invalid'
    const c = pending.challenge
    if (
      response.ticketId !== c.ticketId ||
      response.sessionId !== c.sessionId ||
      response.generation !== c.generation
    )
      return 'approval_invalid'
    if (expired(c) || response.decision === 'deny') {
      pending = undefined
      return response.decision === 'deny' ? 'denied' : 'approval_expired'
    }
    pending.approved = true
    return 'reobserve'
  }

  // Reobserve with the driver AFTER approval. Burn the ticket even when revalidation fails.
  function consume(
    ticketId: string,
    fresh: ActionIntent,
  ): Rejection | 'target_changed' | 'approved' {
    if (!pending || pending.challenge.ticketId !== ticketId) return 'approval_invalid'
    const entry = pending
    pending = undefined
    const c = entry.challenge
    if (!entry.approved) return 'approval_invalid'
    if (expired(c)) return 'approval_expired'
    if (
      !isActionIntent(fresh) ||
      c.requestId !== fresh.requestId ||
      c.action !== fresh.action ||
      entry.grantHash !== hash(fresh.grant) ||
      c.argsHash !== hash(fresh.args)
    )
      return 'approval_invalid'
    if (
      entry.snapshotId === fresh.target.snapshotId ||
      c.targetHash !== hash(targetIdentity(fresh))
    )
      return 'target_changed'
    return 'approved'
  }

  return {
    issue,
    respond,
    consume,
    revoke: () => {
      pending = undefined
    },
  }
}

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { db } from '@/lib/db'
import { verifyEmailOtp } from '@/lib/email-otp'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { clearAvatarReview, deleteUserAvatars } from '@/lib/identity/avatar-upload'
import { signInWithPassword } from '@/lib/identity/password'
import { users } from '@/lib/identity/shared'
import { deleteAllPersonalCredentials } from '@/lib/personal-credentials'
import { setAsideSignIns } from '@/mexerica/credential-ends'
import { endConnectionsOf } from '@/mexerica/external-mcp/store'
import { ownsSharedTeam } from '@/mexerica/team-data/origin/account-teams'
import { pauseLeaverBoxes } from '@/mexerica/team-data/origin/leaving-boxes'
import { endLiveCallsOf } from '@/mexerica/voice/live-calls'

import type { NuphosUser } from '@/lib/identity'

type DeletionRequest = {
  _id: string
  email: string
  requestedAt: Date
  dueAt: Date
  status: 'requested' | 'in_progress' | 'completed'
  updatedAt: Date
  handledBy?: string
  evidence?: string
  completedAt?: Date
  /** Asked for by the server's operators: due at once, with no 30 days to wait. */
  immediate?: true
  /** Boxes in the person's own teams still to pause: all, or these (leaving-boxes.ts). */
  boxesPending?: true | string[]
}

const requests = () => db().collection<DeletionRequest>('account_deletion_requests')

export async function getDeletionRequest(userId: string) {
  const request = await requests().findOne({ _id: userId })

  if (!request) return { request: null }

  return {
    request: { status: request.status, requestedAt: request.requestedAt, dueAt: request.dueAt },
  }
}

/**
 * Whether the account is no more. A computer asks it about what it keeps of an account, which by
 * then has no sign-in to ask with. It says nothing of an account that exists or never did.
 */
export async function accountErased(userId: string) {
  if (!ObjectId.isValid(userId)) return false
  const request = await requests().findOne({ _id: userId, status: 'completed' })

  return !!request && !(await users().findOne({ _id: new ObjectId(userId) }))
}

export async function requestAccountDeletion(user: NuphosUser, input: unknown) {
  const body = input as { confirmation?: unknown; code?: unknown; password?: unknown } | null

  if (
    body?.confirmation !== 'DELETE' ||
    (typeof body.code !== 'string' && typeof body.password !== 'string')
  ) {
    throw new AppError(
      400,
      'confirmation_required',
      'Enter DELETE and confirm with your password or an email verification code',
    )
  }
  // A repeat while the request is pending finishes the cleanup below, which may have failed.
  if (!(await requests().findOne({ _id: user.id }))) await storeRequest(user, body)
  await endAccountUse(user.id)
  // A pause takes a while and nobody waits for it; one that fails is tried again every hour.
  void pauseLeaverBoxes(user.id).catch((error: unknown) => {
    logError('mexerica.leaving_box.pause_failed', error)
  })

  return getDeletionRequest(user.id)
}

/** What a deletion ends as soon as it is asked for. */
export async function endAccountUse(userId: string) {
  endLiveCallsOf(userId)
  // Stop acting as this member at GitHub / Linear right away. With an eraser to try again, a
  // sign-in the service did not end is kept for it.
  if (config.mexericaAccountErasure.mode === 'erase') await setAsideSignIns(userId)
  await deleteAllPersonalCredentials(userId)
  await endConnectionsOf(userId)
  await clearAvatarReview(userId)
  await deleteUserAvatars(userId)
}

async function storeRequest(user: NuphosUser, body: { code?: unknown; password?: unknown }) {
  // Before the code is spent, so the same one still works once the team is settled.
  if (await ownsSharedTeam(user.id)) {
    throw new AppError(
      409,
      'owns_shared_team',
      'You own a team that has other people in it. First remove them in Members, or delete the team in Settings → General on a computer. Then ask to delete your account again.',
    )
  }
  const verified =
    typeof body.password === 'string'
      ? await signInWithPassword({ email: user.email, password: body.password })
      : await verifyEmailOtp(user.email, body.code as string)

  if (verified.id !== user.id)
    throw new AppError(403, 'account_mismatch', 'Verify this account’s email')
  const now = new Date()

  // One durable request per identity. Retries cannot extend the 30-day deadline.
  await requests().updateOne(
    { _id: user.id },
    {
      $setOnInsert: {
        email: user.email,
        requestedAt: now,
        dueAt: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
        status: 'requested',
        updatedAt: now,
        boxesPending: true,
      },
    },
    { upsert: true },
  )
}

export async function listDeletionRequests() {
  const items = await requests()
    .find({ status: { $ne: 'completed' } })
    .sort({ dueAt: 1 })
    .limit(200)
    .toArray()
  const total = await requests().countDocuments({ status: { $ne: 'completed' } })

  return {
    items: items.map((item) => ({ ...item, overdue: item.dueAt.getTime() < Date.now() })),
    total,
  }
}

export async function updateDeletionRequest(userId: string, adminUserId: string, input: unknown) {
  const body = input as { status?: unknown; evidence?: unknown } | null

  if (!ObjectId.isValid(userId) || !['in_progress', 'completed'].includes(String(body?.status))) {
    throw new AppError(400, 'invalid_request', 'Select a valid deletion request and status')
  }
  const evidence = typeof body?.evidence === 'string' ? body.evidence.trim() : ''

  if (evidence.length < 20 || evidence.length > 4000) {
    throw new AppError(
      400,
      'evidence_required',
      'Record 20–4000 characters of processing evidence without personal data',
    )
  }
  if (body?.status === 'completed') {
    // This is a receipt, not a delete button. Operators must finish the purge
    // runbook first; do not hide a still-active identity behind a completed flag.
    const account = await users().findOne({ _id: new ObjectId(userId) })

    if (account)
      throw new AppError(
        409,
        'account_not_erased',
        'Permanently erase the account and finish the deletion runbook before recording completion',
      )
  }
  const now = new Date()
  const result = await requests().updateOne(
    { _id: userId, status: { $ne: 'completed' } },
    {
      $set: {
        status: body!.status as 'in_progress' | 'completed',
        evidence,
        handledBy: adminUserId,
        updatedAt: now,
        ...(body?.status === 'completed' ? { email: '', completedAt: now } : {}),
      },
    },
  )

  if (!result.matchedCount) throw new AppError(404, 'not_found', 'Open deletion request not found')

  return { ok: true }
}

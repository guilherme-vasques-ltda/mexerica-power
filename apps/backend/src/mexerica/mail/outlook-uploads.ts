import { mailAccounts, owned } from './accounts'
import { mailErrors } from './errors'
import { NETWORK_TIMEOUT_MS } from './network'
import { outlookId } from './outlook-message'
import { outlookGrant } from './sign-in/grants'
import { SEND_TIMEOUT_MS } from './smtp'

import type { OutlookRow } from './accounts'
import type { OutlookConnection } from './outlook-direct'
import type { MailScope } from './plugin'

/** Only drafts being prepared, never a URL, token, message or attachment. */
export async function beginUpload(row: OutlookRow, id: string) {
  await mailAccounts().updateOne(outlookGrant(row), {
    $pull: { 'direct.uploads': { until: { $lte: new Date() } } },
  })
  const result = await mailAccounts().updateOne(outlookGrant(row), {
    $push: { 'direct.uploads': { id, until: new Date(Date.now() + SEND_TIMEOUT_MS / 2) } },
  })

  if (!result.matchedCount) throw mailErrors.signInAgain()
}

const active = (row: OutlookRow, id: string) => ({
  ...outlookGrant(row),
  status: 'connected' as const,
  'direct.secret': { $exists: true },
  'direct.access': { $all: ['send', 'organize'] },
  'direct.uploads': { $elemMatch: { id, until: { $gt: new Date() } } },
})

/** Microsoft accepts this upload URL without a token. Check the original grant ourselves. */
export async function checkUpload(row: OutlookRow, id: string) {
  if (!(await mailAccounts().findOne(active(row, id), { projection: { _id: 1 } })))
    throw mailErrors.signInAgain()
}

/** Sending and removing compete for the same receipt, even across server processes. */
export async function claimUpload(row: OutlookRow, id: string) {
  const result = await mailAccounts().updateOne(active(row, id), {
    $pull: { 'direct.uploads': { id } },
  })

  return result.modifiedCount === 1
}

/** An immutable message id can still refer to the message after the user sent it. */
export async function discardDraft(
  request: OutlookConnection['request'],
  row: OutlookRow,
  id: string,
  signal: AbortSignal,
) {
  try {
    const path = `/me/messages/${outlookId(decodeURIComponent(id))}`
    const { status, data } = await request(
      row,
      { signal },
      { method: 'GET', path, query: { $select: 'isDraft' } },
    )

    if (status === 200 && (data as { isDraft?: unknown } | undefined)?.isDraft === true)
      await request(row, { signal }, { method: 'DELETE', path })
  } catch {
    // A provider outage or revoked access cannot prevent local removal.
  }
}

/** Claim before dropping the grant. Microsoft can be offline; removal still proceeds. */
export async function cancelUploads(scope: MailScope, id: string, outlook: OutlookConnection) {
  const row = await mailAccounts().findOneAndUpdate(
    { ...owned(scope), _id: id, provider: 'outlook', 'direct.uploads.0': { $exists: true } },
    { $unset: { 'direct.uploads': '' } },
    { returnDocument: 'before' },
  )

  if (row?.provider !== 'outlook') return
  const signal = AbortSignal.timeout(NETWORK_TIMEOUT_MS)

  for (const upload of row.direct.uploads ?? []) {
    if (signal.aborted || upload.until.getTime() <= Date.now()) continue
    await discardDraft(outlook.request, row, upload.id, signal)
  }
}

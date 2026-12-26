import { CONTACT_ID, parseGroupCode } from './contacts.ts'
import { record, text } from './contract.ts'

import type { WhatsappRequest } from './client.ts'

export type Draft = {
  id: string
  revision: number
  account: string
  reference: string
  latest?: string
  groupCode?: string
  text: string
  valid: boolean
}

export type DraftOp =
  | { kind: 'drafts'; contactId: string }
  | { kind: 'sendDraft'; id: string; revision: number; text: string }
  | { kind: 'reviewDraft'; id: string; revision: number }
  | { kind: 'discardDraft'; id: string; revision: number }

export type Decision =
  'reviewed' | 'sent' | 'discarded' | 'review_again' | 'unavailable' | 'delivery_unknown'

function checkedId(id: unknown) {
  if (typeof id !== 'string' || !CONTACT_ID.test(id)) throw new Error('Invalid id')

  return id
}

function checkedRevision(n: unknown) {
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 1)
    throw new Error('Invalid revision')

  return n
}

function checkedText(value: unknown) {
  const draft = text(value, 4096)

  if (!draft?.trim()) throw new Error('Invalid draft')

  return draft
}

export async function draftRequest(
  request: WhatsappRequest,
  path: string,
  op: DraftOp,
): Promise<Draft[] | Decision> {
  if (op.kind === 'drafts') {
    const rows = await request(
      'GET',
      path + '/contacts/' + checkedId(op.contactId) + '/drafts',
    ).catch((err: unknown) => {
      if ((err as { status?: number })?.status === 404) return []
      throw err
    })

    if (!Array.isArray(rows)) throw new Error('Invalid drafts')

    return rows.map((item: unknown) => {
      const row = record(item)
      const account = text(row.account)

      if (!account) throw new Error('Invalid account')

      return {
        id: checkedId(row.id),
        revision: checkedRevision(row.revision),
        account,
        reference: checkedId(row.reference),
        ...(row.latest !== undefined ? { latest: checkedId(row.latest) } : {}),
        ...(row.groupCode !== undefined ? { groupCode: parseGroupCode(row.groupCode) } : {}),
        text: checkedText(row.text),
        valid: row.valid === true,
      }
    })
  }
  const revision = checkedRevision(op.revision)
  const sending = op.kind === 'sendDraft'
  const url =
    path +
    '/drafts/' +
    checkedId(op.id) +
    (sending ? '/send' : op.kind === 'reviewDraft' ? '/review' : '/discard')
  const { status } = record(
    await request('POST', url, sending ? { revision, text: checkedText(op.text) } : { revision }),
  )

  if (
    status === 'reviewed' ||
    status === 'sent' ||
    status === 'discarded' ||
    status === 'review_again' ||
    status === 'unavailable'
  )
    return status

  return 'delivery_unknown'
}

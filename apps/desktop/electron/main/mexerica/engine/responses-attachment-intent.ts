import { attachmentError } from './responses-attachment-bytes.ts'

export const responsesAttachmentMeta = 'mexerica/responsesAttachments'
const version = 1 as const
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u

export const validAttachmentId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/u.test(value)

export type AttachmentIntent = { version: 1; receipt: string; turnId: string }

export function attachmentScope(
  account: string,
  connectionRevision: string,
  team: string,
  conversation: string,
  turn: string,
) {
  return { account, connectionRevision, team, conversation, turn }
}

export function readAttachmentIntent(raw: unknown): AttachmentIntent | undefined {
  if (raw === undefined) return
  if (!raw || typeof raw !== 'object') throw attachmentError('consent_required')
  const { version: revision, receipt, turnId } = raw as Partial<AttachmentIntent>

  if (
    revision !== version ||
    typeof receipt !== 'string' ||
    !uuid.test(receipt) ||
    !validAttachmentId(turnId)
  )
    throw attachmentError('consent_required')

  return { version, receipt, turnId }
}

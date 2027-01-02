// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What the composer holds as typed text, and what a draft session reads from and reports.
import { formatRecipients } from './model.ts'

import type {
  CreatedDraft,
  Draft,
  DraftInput,
  ForwardInput,
  SendResult,
} from '../../../shared/mexerica/mail-contract.ts'

export type DraftFields = {
  accountId: string
  to: string
  cc: string
  bcc: string
  subject: string
  text: string
}

export type DraftApi = {
  createDraft(body: DraftInput): Promise<Draft>
  forward(body: ForwardInput): Promise<CreatedDraft>
  updateDraft(draftId: string, revision: number, body: DraftInput): Promise<Draft>
  drafts(): Promise<Draft[]>
  send(draftId: string, revision: number, digest: string): Promise<SendResult>
  reopen(draftId: string, revision: number): Promise<Draft>
  attach(draftId: string, revision: number, file: File): Promise<Draft>
  removeAttachment(draftId: string, attachmentId: string, revision: number): Promise<Draft>
  deleteDraft(draftId: string): Promise<void>
}

/** What the composer opens with; `forward` is the message whose files come along. */
export type DraftStart = DraftInput & { forward?: string }

export type DraftSnapshot = {
  fields: DraftFields
  draft: Draft | null
  /** A forwarded message whose files are not in the draft yet: it cannot be sent. */
  files: 'waiting' | 'failed' | null
  /** Files of the forwarded message that did not fit in the draft. */
  leftOut: string[]
  busy: 'saving' | 'attaching' | 'sending' | null
  /** The last send got no clear answer: it waits until the person says they checked. */
  unconfirmed: boolean
  /** Sent or discarded, or gone from the server: nothing is written again. */
  done: boolean
  dirty: boolean
}

export type SendOutcome =
  | { state: 'sent'; rejected: string[]; savedToSent: boolean }
  | { state: 'uncertain' | 'unknown' | 'invalid' | 'empty' | 'tooMany' | 'ignored' }

export const emptyFields = (accountId: string): DraftFields => ({
  accountId,
  to: '',
  cc: '',
  bcc: '',
  subject: '',
  text: '',
})

export const fieldsOf = (input: DraftInput): DraftFields => ({
  accountId: input.accountId,
  to: formatRecipients(input.to),
  cc: formatRecipients(input.cc),
  bcc: formatRecipients(input.bcc),
  subject: input.subject,
  text: input.text,
})

export const hasContent = (fields: DraftFields) =>
  [fields.to, fields.cc, fields.bcc, fields.subject, fields.text].some((value) => value.trim())

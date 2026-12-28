// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// One draft being written: every request about it runs in order, and it is only ever sent with the
// revision and digest of exactly what is on screen, after the person asked (MEP-1587).
import { parseAtlasError } from '../../api/errors.ts'

import { MAIL_LIMITS } from '../../../shared/mexerica/mail-contract.ts'
import { emptyFields, fieldsOf, hasContent } from './draft-fields.ts'
import { parseRecipients } from './model.ts'

import type { Draft, DraftInput } from '../../../shared/mexerica/mail-contract.ts'
import type {
  DraftApi,
  DraftFields,
  DraftSnapshot,
  DraftStart,
  SendOutcome,
} from './draft-fields.ts'

/** The refusals that say for certain the message did not leave. */
const NOT_SENT = new Set([
  'mail_sign_in_failed',
  'mail_unreachable',
  'mail_gmail_unreachable',
  'mail_gmail_reconnect',
  'mail_gmail_off',
  'mail_sign_in_again',
  'mail_access_send',
  'mail_access_organize',
  'mail_outlook_unreachable',
  'mail_outlook_off',
  'mail_host_not_allowed',
  'mail_account_limit',
  'mail_inactive',
  'mail_not_found',
  'mail_draft_changed',
  'mail_send_refused',
  'mail_too_large',
  'mail_busy',
])

const codeOf = (error: unknown) => parseAtlasError(error).code

export function createDraftSession({
  api,
  accountId,
  draft: saved,
  prefill,
}: {
  api: DraftApi
  accountId: string
  draft?: Draft
  prefill?: DraftStart
}) {
  const { replyTo, forward } = prefill ?? {}
  const payload = (fields: DraftFields): DraftInput => ({
    accountId: fields.accountId,
    to: parseRecipients(fields.to).people,
    cc: parseRecipients(fields.cc).people,
    bcc: parseRecipients(fields.bcc).people,
    subject: fields.subject,
    text: fields.text,
    ...(replyTo ? { replyTo } : {}),
  })
  const keyOf = (fields: DraftFields) => JSON.stringify(payload(fields))
  let fields = saved ? fieldsOf(saved) : prefill ? fieldsOf(prefill) : emptyFields(accountId)
  let draft = saved ?? null
  let savedKey = keyOf(fields)
  let operation: 'saving' | 'attaching' | null = null
  let sending = false
  let failed = false
  let leftOut: string[] = []
  let unconfirmed = false
  let done = false
  let tail: Promise<unknown> = Promise.resolve()
  const listeners = new Set<() => void>()
  const read = (): DraftSnapshot => ({
    fields,
    draft,
    files: !forward || draft || done ? null : failed ? 'failed' : 'waiting',
    leftOut,
    busy: sending ? 'sending' : operation,
    unconfirmed,
    done,
    dirty: keyOf(fields) !== savedKey,
  })
  let snapshot = read()
  const emit = () => {
    snapshot = read()
    for (const listener of listeners) listener()
  }
  const enqueue = <T>(job: () => Promise<T>): Promise<T> => {
    const next = tail.then(job)

    tail = next.catch(() => undefined)

    return next
  }
  const adopt = (next: Draft) => {
    draft = next
    fields = fieldsOf(next)
    savedKey = keyOf(fields)
  }
  /** Takes the server's version; a draft that is no longer there was sent or removed elsewhere. */
  const reload = async () => {
    const found = (await api.drafts()).find((item) => item.id === draft?.id)

    if (found) adopt(found)
    else {
      draft = null
      done = true
    }
    emit()
  }
  const reloadOnConflict = async (error: unknown) => {
    if (codeOf(error) === 'mail_draft_changed') await reload()
  }
  const during = async <T>(kind: 'saving' | 'attaching', job: () => Promise<T>): Promise<T> => {
    operation = kind
    emit()
    try {
      return await job()
    } catch (error) {
      await reloadOnConflict(error)
      throw error
    } finally {
      operation = null
      emit()
    }
  }
  const create = async (body: DraftInput): Promise<Draft> => {
    if (!forward) return api.createDraft(body)
    failed = false
    try {
      const made = await api.forward({ ...body, forward })

      leftOut = made.leftOut

      return made.draft
    } catch (error) {
      failed = true
      throw error
    }
  }
  /** Writes what is on screen; `required` creates the draft even when nothing was typed yet. */
  const write = async (required: boolean): Promise<Draft | null> => {
    if (done || (draft && draft.state !== 'draft')) return draft
    const key = keyOf(fields)
    const body = payload(fields)

    if (draft && key === savedKey) return draft
    if (!draft && !required && (key === savedKey || !hasContent(fields))) return null

    return during('saving', async () => {
      draft = draft ? await api.updateDraft(draft.id, draft.revision, body) : await create(body)
      savedKey = key

      return draft
    })
  }
  const writable = async () => {
    const current = await write(true)

    return !done && current?.state === 'draft' ? current : null
  }

  /** What the server said, or could not say, about a send that failed. */
  const afterFailedSend = async (error: unknown): Promise<SendOutcome> => {
    const code = codeOf(error)

    if (code && NOT_SENT.has(code)) {
      await reload().catch(() => undefined)
      throw error
    }
    unconfirmed = true
    await reload().catch(() => undefined)

    return { state: 'unknown' }
  }
  const deliver = async (): Promise<SendOutcome> => {
    const typed = [fields.to, fields.cc, fields.bcc].map(parseRecipients)
    const count = typed.reduce((total, list) => total + list.people.length, 0)

    if (typed.some((list) => list.invalid)) return { state: 'invalid' }
    if (!count) return { state: 'empty' }
    if (count > MAIL_LIMITS.recipients) return { state: 'tooMany' }
    const current = await writable()

    if (!current) return { state: 'ignored' }
    try {
      const result = await api.send(current.id, current.revision, current.digest)

      if (result.state === 'sent') {
        done = true

        return result
      }
      draft = result.draft

      return { state: 'uncertain' }
    } catch (error) {
      return afterFailedSend(error)
    }
  }

  return {
    snapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener)

      return () => {
        listeners.delete(listener)
      }
    },
    edit(patch: Partial<DraftFields>) {
      if (done || sending || (draft && draft.state !== 'draft')) return
      fields = { ...fields, ...patch }
      emit()
    },
    /** Asks for the files of a forwarded message as soon as it opens, so the person sees them. */
    prepare: () => enqueue(() => (forward ? write(true) : Promise.resolve(null))),
    save: () => enqueue(() => write(false)),
    /** Saves what is left when the composer closes. */
    flush: () => (done || sending ? Promise.resolve(null) : enqueue(() => write(false))),
    attach: (file: File) =>
      enqueue(async () => {
        const current = await writable()

        if (!current) return
        await during('attaching', async () => {
          draft = await api.attach(current.id, current.revision, file)
        })
      }),
    detach: (attachmentId: string) =>
      enqueue(async () => {
        const current = await writable()

        if (!current) return
        await during('attaching', async () => {
          draft = await api.removeAttachment(current.id, attachmentId, current.revision)
        })
      }),
    async send(): Promise<SendOutcome> {
      if (sending || done || unconfirmed || read().files || (draft && draft.state !== 'draft'))
        return { state: 'ignored' }
      sending = true
      emit()
      try {
        return await enqueue(deliver)
      } finally {
        sending = false
        emit()
      }
    },
    acknowledge() {
      unconfirmed = false
      emit()
    },
    refresh: () => enqueue(reload),
    /** From "it may have gone out" back to a draft, so the person can decide again. */
    reopen: () =>
      enqueue(async () => {
        if (!draft) return
        try {
          adopt(await api.reopen(draft.id, draft.revision))
          unconfirmed = false
        } catch (error) {
          await reloadOnConflict(error)
          throw error
        }
        emit()
      }),
    async discard() {
      if (sending || draft?.state === 'sending') return
      done = true
      emit()
      try {
        await enqueue(async () => {
          if (draft) await api.deleteDraft(draft.id)
        })
      } catch (error) {
        done = false
        await enqueue(() => reloadOnConflict(error))
        emit()
        throw error
      }
    },
  }
}

export type DraftSession = ReturnType<typeof createDraftSession>

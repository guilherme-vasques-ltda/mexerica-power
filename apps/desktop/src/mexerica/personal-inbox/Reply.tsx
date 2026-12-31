import { useId, useRef } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { replyAbout, replyProblem } from './copy'
import { useCheckReply, useResolveReply, useSendReply, useStartInbox } from './queries'
import { readDraft, UNCONFIRMED, useReplyDraft, writeDraft } from './reply-draft'

import type { InboxContext, InboxItem } from '../../../shared/mexerica/personal-inbox'
import type { KeyboardEvent } from 'react'

/** Who the reply goes as and where, the field, and what became of the last try. */
export function Reply({
  teamId,
  item,
  target,
}: {
  teamId: string
  item: InboxItem
  target: NonNullable<InboxContext['reply']>
}) {
  const draft = useReplyDraft(item.key)
  const send = useSendReply(teamId, item)
  const check = useCheckReply(teamId, item)
  const resolve = useResolveReply(teamId, item)
  const start = useStartInbox(teamId)
  const aboutId = useId()
  const asana = item.source === 'asana'
  const field = useRef<HTMLTextAreaElement>(null)
  const sending = send.isPending
  // What the server still has open may come from another device, with no draft here.
  const pending =
    item.reply?.operationId ?? (draft.problem === UNCONFIRMED ? draft.operationId : undefined)
  const unconfirmed = !sending && pending !== undefined
  const answered = resolve.data ?? check.data
  const answer = answered && 'state' in answered ? answered : undefined
  const unrecorded =
    answer?.reason === 'unrecorded' ||
    (answered && 'error' in answered && answered.error === 'personal_inbox_reply_missing')
  const canResolve = unconfirmed && (answer?.canResolve ?? item.reply?.canResolve) === true
  // A check of another device's reply leaves no draft to carry why it was not sent.
  const refused = answer?.state === 'failed'
  const problem = unconfirmed
    ? unrecorded
      ? 'unrecorded'
      : UNCONFIRMED
    : (draft.problem ?? (refused ? 'not_found' : undefined))
  const ready = !sending && !unconfirmed && draft.text.trim() !== ''
  // The refusal itself says so: the warning does not wait for the conversation to be read again.
  const sent = send.data && 'state' in send.data ? send.data : undefined
  const shared = target.shared || draft.problem === 'shared' || sent?.reason === 'shared'

  // Looking for what may already be there only reads, so it needs no permission.
  if (!target.allowed && !unconfirmed) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-secondary">
        {asana
          ? t('To comment from here, Asana asks for one more permission.')
          : t('To reply from here, Slack asks for one more permission.')}
        <Button
          size="xs"
          variant="secondary"
          disabled={start.isPending}
          onClick={() =>
            start.mutate({ source: item.source, accountId: item.accountId, write: true })
          }
        >
          {asana ? t('Allow comments') : t('Allow replies')}
        </Button>
      </div>
    )
  }
  const submit = () => {
    const { text, operationId = crypto.randomUUID(), problem: marked } = readDraft(item.key)

    // Marked before anything leaves, so a second press finds it already on its way.
    if (!ready || marked === UNCONFIRMED) return
    writeDraft(item.key, { text, operationId, problem: UNCONFIRMED })
    // What was said about an earlier try does not speak for this one.
    check.reset()
    resolve.reset()
    send.mutate({ operationId, text, shared })
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      submit()
    }
  }

  return (
    <div className="space-y-1.5">
      <p id={aboutId} className="text-tertiary">
        {replyAbout(item, target)}
        {asana && <span className="block">{t('Commenting does not complete the task.')}</span>}
        {shared && (
          <span className="block text-status-attention">
            {t('This channel is shared with another company.')}
          </span>
        )}
      </p>
      <textarea
        ref={field}
        aria-label={asana ? t('Comment') : t('Reply')}
        aria-describedby={aboutId}
        dir="auto"
        rows={3}
        maxLength={4000}
        value={draft.text}
        readOnly={sending || unconfirmed}
        onChange={(event) => writeDraft(item.key, { text: event.currentTarget.value })}
        onKeyDown={onKeyDown}
        className="w-full resize-y rounded-md border border-line-control bg-surface-sunken p-2 text-main focus:outline-auto"
      />
      <div className="flex flex-wrap items-center gap-2">
        {unconfirmed ? (
          <Button
            size="xs"
            variant="secondary"
            disabled={check.isPending}
            onClick={() => check.mutate(pending!)}
          >
            {t('Check if it was sent')}
          </Button>
        ) : (
          <Button size="xs" disabled={!ready} onClick={submit}>
            {sending ? t('Sending…') : t('Send')}
          </Button>
        )}
        {canResolve &&
          [true, false].map((sent) => (
            <Button
              key={String(sent)}
              size="xs"
              variant="ghost"
              disabled={resolve.isPending || check.isPending}
              onClick={() => {
                // These buttons leave once it is settled; the keyboard stays with the reply.
                field.current?.focus()
                resolve.mutate({ operationId: pending!, sent })
              }}
            >
              {sent ? t('It is there') : t('It is not there')}
            </Button>
          ))}
        <span role="status" className="min-w-0 flex-1 text-secondary">
          {!sending && problem && replyProblem(item.source, problem)}
        </span>
      </div>
    </div>
  )
}

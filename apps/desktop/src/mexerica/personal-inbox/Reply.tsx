import { useId } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { replyProblem } from './copy'
import { useCheckReply, useSendReply, useStartInbox } from './queries'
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
  const start = useStartInbox(teamId)
  const aboutId = useId()
  const about = { account: target.as, channel: target.place, person: target.person ?? '' }
  const sending = send.isPending
  const unconfirmed = !sending && draft.problem === UNCONFIRMED
  const ready = !sending && !unconfirmed && draft.text.trim() !== ''

  if (!target.allowed) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-secondary">
        {t('To reply from here, Slack asks for one more permission.')}
        <Button
          size="xs"
          variant="secondary"
          disabled={start.isPending}
          onClick={() =>
            start.mutate({ source: item.source, accountId: item.accountId, write: true })
          }
        >
          {t('Allow replies')}
        </Button>
      </div>
    )
  }
  const submit = () => {
    const { text, operationId = crypto.randomUUID(), problem } = readDraft(item.key)

    // Marked before anything leaves, so a second press finds it already on its way.
    if (!ready || problem === UNCONFIRMED) return
    writeDraft(item.key, { text, operationId, problem: UNCONFIRMED })
    send.mutate({ operationId, text })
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
        {target.person
          ? t('Reply as {account} in {channel}, in the thread started by {person}', about)
          : t('Reply as {account} in {channel}', about)}
        {target.shared && (
          <span className="block text-status-attention">
            {t('This channel is shared with another company.')}
          </span>
        )}
      </p>
      <textarea
        aria-label={t('Reply')}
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
            onClick={() => check.mutate()}
          >
            {t('Check if it was sent')}
          </Button>
        ) : (
          <Button size="xs" disabled={!ready} onClick={submit}>
            {sending ? t('Sending…') : t('Send')}
          </Button>
        )}
        <span role="status" className="min-w-0 flex-1 text-secondary">
          {!sending && draft.problem && replyProblem(draft.problem)}
        </span>
      </div>
    </div>
  )
}

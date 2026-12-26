import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { contactName, shortTime } from './conversation-format'
import { ReadFailed } from './ReadFailed'
import { mediaText, waText } from './texts'
import { useWhatsappDrafts, whatsappKey } from './use-whatsapp'

import type { WhatsappContact } from './contacts'
import type { Draft } from './drafts'
import type { WhatsappMessage } from './messages'

type Props = { teamId: string; bot: string; contact: WhatsappContact; messages: WhatsappMessage[] }

function messageBody(message?: WhatsappMessage) {
  return message?.text || message?.transcript || (message?.media && mediaText[message.media.type]())
}

function Review({ teamId, bot, contact, messages, draft }: Props & { draft: Draft }) {
  const [text, setText] = useState(draft.text)
  const reference = messages.find((message) => message.id === draft.reference)
  const latest = messages.find((message) => message.id === draft.latest)
  const masked = !contact.group && (contact.maskedNumber || reference?.maskedNumber)
  const name = contact.group
    ? contact.groupCode && contact.groupCode === draft.groupCode && contactName(contact)
    : contact.name || messages.find((m) => m.by === 'contact' && m.senderName)?.senderName
  const context = messageBody(reference) && (!draft.latest || messageBody(latest))
  const ready = draft.valid && context && (name || masked)

  const { mutate: decide, isPending: busy } = useMutation(
    {
      gcTime: 0,
      mutationFn: (action: 'send' | 'discard' | 'review') => {
        const { id, revision } = draft

        if (action === 'send')
          return window.api.mexericaWhatsapp(teamId, bot, { kind: 'sendDraft', id, revision, text })

        return window.api.mexericaWhatsapp(teamId, bot, {
          kind: action === 'review' ? 'reviewDraft' : 'discardDraft',
          id,
          revision,
        })
      },
      onSuccess: (result) => {
        if (result === 'reviewed') return
        if (result === 'sent' || result === 'discarded') toast.success(t('Done'))
        else if (result === 'delivery_unknown')
          toast.info(
            waText.unconfirmed(),
            t('It was not sent again. Check this chat before you try again.'),
          )
        else if (result === 'unavailable')
          toast.info(t('Message not sent'), t('Try again in a moment.'))
        else toast.info(t('Review again'))
      },
      onError: (err, action) => {
        const send = action === 'send'

        toast.apiError(send ? waText.unconfirmed() : waText.changeFailed(), err, {
          fallback: send
            ? t('It was not sent again. Check this chat before you try again.')
            : t('Review again'),
        })
      },
      onSettled: () => queryClient.invalidateQueries({ queryKey: whatsappKey(teamId, bot) }),
    },
    queryClient,
  )

  return (
    <article className="space-y-2 rounded-lg border border-line-control bg-surface-raised p-3 text-start text-sm text-main">
      <p className="font-medium">
        {t('Draft')} · <bdi dir="ltr">{draft.account}</bdi>{' '}
        <span className="inline-block rtl:-scale-x-100">→</span>{' '}
        <bdi>{name || masked || contactName(contact)}</bdi> {name && masked}
      </p>
      {reference && (
        <blockquote
          dir="auto"
          className="whitespace-pre-wrap break-words border-s-2 border-line-control ps-2 text-xs text-secondary"
        >
          <bdi>{shortTime(reference.at)}</bdi> · <bdi>{messageBody(reference)}</bdi>
        </blockquote>
      )}
      {latest && (
        <blockquote
          dir="auto"
          className="whitespace-pre-wrap break-words border-s-2 border-line-control ps-2 text-xs text-secondary"
        >
          {t('Latest')} · <bdi>{shortTime(latest.at)}</bdi> · <bdi>{messageBody(latest)}</bdi>
        </blockquote>
      )}
      {!ready && (
        <p className="text-xs text-secondary">
          {!context && draft.valid ? waText.loadOlder() : t('Review again')}
        </p>
      )}
      <textarea
        aria-label={t('Draft')}
        dir="auto"
        rows={4}
        maxLength={4096}
        value={text}
        disabled={busy}
        className="w-full resize-y rounded-md border border-line-control bg-surface-sunken p-2 text-main focus:outline-auto"
        onChange={(event) => setText(event.currentTarget.value)}
      />
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => decide('discard')}>
          {t('Discard')}
        </Button>
        {!draft.valid ? (
          <Button size="sm" disabled={busy} onClick={() => decide('review')}>
            {t('Review again')}
          </Button>
        ) : (
          <Button
            size="sm"
            disabled={busy || !ready || !text.trim()}
            onClick={() => decide('send')}
          >
            {t('Send')}
          </Button>
        )}
      </div>
    </article>
  )
}

export function WhatsappDrafts(props: Props) {
  const { teamId, bot, contact } = props
  const read = useWhatsappDrafts(teamId, bot, contact.id)

  if (read.isPending) return <span className="sr-only">{t('Loading…')}</span>
  if (!read.isError && !read.data.length) return null

  return (
    <div className="max-h-[50%] space-y-2 overflow-y-auto p-3">
      {read.isError && (
        <ReadFailed text={waText.conversationFailed()} onRetry={() => void read.refetch()} />
      )}
      {read.data?.map((draft) => (
        <Review
          key={`${teamId}:${bot}:${contact.id}:${draft.id}`}
          {...props}
          draft={read.isError ? { ...draft, valid: false } : draft}
        />
      ))}
    </div>
  )
}

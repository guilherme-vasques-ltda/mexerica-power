import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { mailClient } from './client'
import { mailError } from './errors'
import { FollowUpButton } from './FollowUpButton'
import { modeLabel } from './follow-up-label'
import { mailKeys } from './keys'
import { MessageFrame } from './MessageFrame'
import { useMailState } from './queries'

import type { MailScope } from './client'
import type { Message } from '../../../shared/mexerica/mail-contract'
import type { FollowUpCard } from '../../../shared/mexerica/mail-follow-ups'

const oneHourLater = () => new Date(Date.now() + 3600000).toISOString()

function draftFor(item: FollowUpCard) {
  if (item.state !== 'pending' || item.mode === 'mine') return

  return item.mode === 'approval' && item.reference
    ? t('Hi, could you confirm whether you approve #{number}?', { number: item.reference })
    : t('Hi, could you reply to this message?')
}

const when = (at: string, timeZone: string) =>
  new Date(at).toLocaleString(undefined, { timeZone, dateStyle: 'medium', timeStyle: 'short' })

function Reminder({ item, scope }: { item: FollowUpCard; scope: MailScope }) {
  const { accountId, messageId, version } = item
  const [source, setSource] = useState<Message>()
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState(draftFor(item))
  const change = async (action: 'open' | 'dismiss' | 'snooze') => {
    setBusy(true)
    try {
      const client = mailClient(scope)

      if (action === 'open') {
        setSource(await client.message(accountId, messageId, false))

        return
      }
      const key = { accountId, messageId, version }

      await client.changeReminder(
        action === 'dismiss' ? { ...key, action } : { ...key, action, until: oneHourLater() },
      )
      await queryClient.invalidateQueries({ queryKey: mailKeys.reminders(scope) })
    } catch (error) {
      mailError(t('Could not verify this conversation.'), error)
    } finally {
      setBusy(false)
    }
  }
  const copy = async () => {
    if (!draft) return
    try {
      await navigator.clipboard.writeText(draft)
      toast.success(t('Copied'))
    } catch {
      toast.error(t('Could not copy'))
    }
  }

  return (
    <li className="space-y-1 rounded-lg bg-surface-muted p-2 text-xs break-words text-secondary">
      <p className="font-medium text-primary">
        {item.state === 'unavailable'
          ? t('Could not verify this conversation.')
          : modeLabel(item.mode)}
        {item.reference && <bdi> #{item.reference}</bdi>}
      </p>
      <div>
        <bdi>{item.address}</bdi>
        {item.peer && (
          <>
            {' '}
            · <bdi>{item.peer}</bdi>
          </>
        )}
      </div>
      {item.excerpt && (
        <p className="line-clamp-3" dir="auto">
          {item.excerpt}
        </p>
      )}
      <p>
        {t('Deadline')} · {when(item.dueAt, item.timeZone)} · <bdi>{item.timeZone}</bdi>
      </p>
      {item.state === 'scheduled' && (
        <p>
          {t('Reminder')} · {when(item.nextAt, item.timeZone)}
        </p>
      )}
      {item.state === 'review' && <p className="font-medium text-primary">{t('Review')}</p>}
      {draftFor(item) && (
        <div>
          <textarea
            className={`${fieldClass} min-h-20 py-1`}
            aria-label={t('Draft')}
            value={draft ?? draftFor(item)}
            onChange={(e) => setDraft(e.target.value)}
          />
          <Button variant="ghost" size="xs" disabled={!draft} onClick={() => void copy()}>
            {t('Copy')}
          </Button>
        </div>
      )}
      <div className="flex flex-wrap gap-1">
        {(['open', 'snooze', 'dismiss'] as const).map((action) =>
          action === 'snooze' && item.state === 'scheduled' ? null : (
            <Button
              key={action}
              size="xs"
              variant={action === 'open' ? 'secondary' : 'ghost'}
              disabled={busy}
              onClick={() => void change(action)}
            >
              {action === 'open'
                ? t('Open')
                : action === 'dismiss'
                  ? t('Dismiss')
                  : t('Snooze') + ' · ' + t('1 hour')}
            </Button>
          ),
        )}
      </div>
      {source && (
        <Modal
          open
          title={source.subject}
          onClose={() => setSource(undefined)}
          footer={
            <ModalFooter>
              <FollowUpButton
                message={source}
                scope={scope}
                address={item.address}
                current={item}
                onClose={() => setSource(undefined)}
              />
            </ModalFooter>
          }
        >
          <ModalBody>
            <div dir="auto" className="min-h-60 break-words whitespace-pre-wrap">
              {source.html === null ? (
                source.text
              ) : (
                <MessageFrame html={source.html} images={false} />
              )}
            </div>
          </ModalBody>
        </Modal>
      )}
    </li>
  )
}

/** Private app-only panel, mounted solely alongside Berga's personal notices. */
export function FollowUps({ scope, compact = false }: { scope: MailScope; compact?: boolean }) {
  const [open, setOpen] = useState(false)
  const state = useMailState(scope)
  const enabled = !!state.data?.active && state.data.mail.followUps === true
  const reminders = useQuery(
    {
      queryKey: mailKeys.reminders(scope),
      queryFn: () => mailClient(scope).reminders(),
      enabled,
      staleTime: 0,
      gcTime: 0,
      retry: false,
      refetchInterval: 60000,
      refetchIntervalInBackground: false,
    },
    queryClient,
  )

  if (!enabled || state.isError) return null
  if (reminders.isError)
    return compact ? null : <p role="alert">{t('Could not load your notices.')}</p>
  if (!reminders.data?.length) return null

  const items = reminders.data.filter((item) => !compact || item.state !== 'scheduled')

  if (!items.length) return null
  const list = (
    <ul aria-label={t('Email')} className="space-y-2">
      {items.map((item) => (
        <Reminder key={item.version + item.state} scope={scope} item={item} />
      ))}
    </ul>
  )

  if (!compact) return list

  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        className="mx-3 mb-2 self-start"
        onClick={() => setOpen(true)}
      >
        {t('Email')} · {t('Reminder')} ({items.length})
      </Button>
      {open && (
        <Modal open title={t('Reminder')} onClose={() => setOpen(false)}>
          <ModalBody>{list}</ModalBody>
        </Modal>
      )}
    </>
  )
}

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
import { modeLabel } from './follow-up-label'
import { FollowUpButton } from './FollowUpButton'
import { mailKeys } from './keys'
import { MessageFrame } from './MessageFrame'

import type { Message } from '../../../shared/mexerica/mail-contract'
import type { FollowUpCard } from '../../../shared/mexerica/mail-follow-ups'
import type { MailScope } from './client'

const oneHourLater = () => new Date(Date.now() + 3600000).toISOString()

function draftFor(item: FollowUpCard) {
  if (item.state !== 'pending' || item.mode === 'mine') return

  return item.mode === 'approval' && item.reference
    ? t('Hi, could you confirm whether you approve #{number}?', { number: item.reference })
    : t('Hi, could you reply to this message?')
}

const when = (at: string, timeZone: string) =>
  new Date(at).toLocaleString(undefined, { timeZone, dateStyle: 'medium', timeStyle: 'short' })

export function FollowUpCardRow({
  item,
  scope,
  managed,
}: {
  item: FollowUpCard
  scope: MailScope
  managed: boolean
}) {
  const { accountId, messageId, version } = item
  const [source, setSource] = useState<Message>()
  const [busy, setBusy] = useState(false)
  const [reviewedCheck, setReviewedCheck] = useState<string>()
  const [draft, setDraft] = useState<string>()
  const change = async (action: 'open' | 'dismiss' | 'snooze' | 'retry') => {
    setBusy(true)
    try {
      const client = mailClient(scope)

      const key = { accountId, messageId, version }

      if (action === 'open') {
        if (managed) {
          const result = await client.changeReminder({ ...key, action: 'detail' })

          if (!result.current) {
            if (result.busy) toast.info(t('Email is busy right now. Try again in a moment.'))
            await queryClient.invalidateQueries({ queryKey: mailKeys.reminders(scope) })

            return
          }
          setDraft(
            result.state === 'pending' ? draftFor({ ...item, state: result.state }) : undefined,
          )
          setReviewedCheck(result.reviewedCheck)
          setSource(result.source)

          return
        }
        setDraft(draftFor(item))
        setSource(await client.message(accountId, messageId, false))

        return
      }
      await client.changeReminder(
        action === 'snooze' ? { ...key, action, until: oneHourLater() } : { ...key, action },
      )
      await queryClient.invalidateQueries({ queryKey: mailKeys.reminders(scope) })
    } catch (error) {
      mailError(t('Could not verify this conversation.'), error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className="space-y-1 rounded-lg bg-surface-muted p-2 text-xs break-words text-secondary">
      <p className="font-medium text-primary">
        {modeLabel(item.mode)}
        {item.reference && <bdi> #{item.reference}</bdi>}
      </p>
      <p>
        <bdi>{item.address}</bdi>
      </p>
      <p>
        {t('Deadline')} · {when(item.dueAt, item.timeZone)} · <bdi>{item.timeZone}</bdi>
      </p>
      {item.state === 'scheduled' && (
        <p>
          {t('Scheduled')} · {when(item.nextAt, item.timeZone)}
        </p>
      )}
      {item.checkedAt && (
        <p>{t('Checked {time}', { time: when(item.checkedAt, item.timeZone) })}</p>
      )}
      {item.state === 'unavailable' && <p>{t('Could not verify this conversation.')}</p>}
      {item.state === 'review' && <p>{t('Review')}</p>}
      {item.state === 'paused' && <p>{t('Follow-up paused')}</p>}
      <div className="flex flex-wrap gap-1">
        <Button
          size="xs"
          variant="secondary"
          disabled={busy || item.state === 'paused'}
          onClick={() => void change('open')}
        >
          {t('Open')}
        </Button>
        {managed && item.state === 'unavailable' && (
          <Button size="xs" variant="ghost" disabled={busy} onClick={() => void change('retry')}>
            {t('Retry')}
          </Button>
        )}
        {item.state !== 'scheduled' && item.state !== 'paused' && (
          <Button size="xs" variant="ghost" disabled={busy} onClick={() => void change('snooze')}>
            {t('Snooze')} · {t('1 hour')}
          </Button>
        )}
        <Button size="xs" variant="ghost" disabled={busy} onClick={() => void change('dismiss')}>
          {t('Dismiss')}
        </Button>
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
                managed={managed}
                reviewedCheck={reviewedCheck}
                onClose={() => setSource(undefined)}
              />
            </ModalFooter>
          }
        >
          <ModalBody>
            <div className="mb-2 text-xs text-secondary">
              <p>
                {t('From')} · <bdi>{source.from[0]?.address}</bdi>
              </p>
              <p>
                {t('To')} · <bdi>{source.to[0]?.address}</bdi>
              </p>
            </div>
            {draft !== undefined && (
              <div className="space-y-1">
                <textarea
                  className={`${fieldClass} min-h-20 py-1`}
                  aria-label={t('Draft')}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                />
                <Button
                  variant="ghost"
                  size="xs"
                  disabled={!draft}
                  onClick={() => {
                    void navigator.clipboard.writeText(draft).then(
                      () => toast.success(t('Copied')),
                      () => toast.error(t('Could not copy')),
                    )
                  }}
                >
                  {t('Copy')}
                </Button>
              </div>
            )}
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

import clsx from 'clsx'
import { CircleAlert, CirclePause, Clock3, ScanEye, TriangleAlert } from 'lucide-react'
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
import { FollowUpActions } from './FollowUpActions'
import { FollowUpButton } from './FollowUpButton'
import { FollowUpTiming, FollowUpWhen } from './FollowUpTiming'
import { mailKeys } from './keys'
import { MessageFrame } from './MessageFrame'

import './follow-up.css'

import type { Message } from '../../../shared/mexerica/mail-contract'
import type { FollowUpCard } from '../../../shared/mexerica/mail-follow-ups'
import type { MailScope } from './client'
import type { FollowUpCardAction } from './FollowUpActions'

const oneHourLater = () => new Date(Date.now() + 3600000).toISOString()

function draftFor(item: FollowUpCard) {
  if (item.state !== 'pending' || item.mode === 'mine') return

  return item.mode === 'approval' && item.reference
    ? t('Hi, could you confirm whether you approve #{number}?', { number: item.reference })
    : t('Hi, could you reply to this message?')
}

const stateMarks = {
  pending: { Icon: CircleAlert, tint: 'bg-status-attention/10', tone: 'text-status-attention' },
  review: { Icon: ScanEye, tint: 'bg-status-warning/10', tone: 'text-status-warning' },
  unavailable: { Icon: TriangleAlert, tint: 'bg-status-danger/10', tone: 'text-status-danger' },
  scheduled: { Icon: Clock3, tint: 'bg-diff-added/10', tone: 'text-diff-added' },
  paused: { Icon: CirclePause, tint: 'bg-surface-muted', tone: 'text-secondary' },
}

export function FollowUpCardRow({
  item,
  scope,
  managed,
  now,
}: {
  item: FollowUpCard
  scope: MailScope
  managed: boolean
  now: Date
}) {
  const { accountId, messageId, version } = item
  const [source, setSource] = useState<Message>()
  const [pending, setPending] = useState<FollowUpCardAction>()
  const [reviewedCheck, setReviewedCheck] = useState<string>()
  const [draft, setDraft] = useState<string>()
  const change = async (action: FollowUpCardAction) => {
    setPending(action)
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
      setPending(undefined)
    }
  }

  const { Icon, tint, tone } = stateMarks[item.state]
  const stateLabel = {
    pending: t('Needs attention'),
    unavailable: t('Could not verify this conversation.'),
    review: t('Review'),
    scheduled: t('Scheduled'),
    paused: t('Follow-up paused'),
  }[item.state]

  return (
    <li
      data-state={item.state}
      className="follow-up-card @container/commitment space-y-2.5 rounded-xl border p-3 [overflow-wrap:anywhere] shadow-[var(--surface-shadow)] hover:shadow-[var(--surface-shadow-raised)] focus-within:shadow-[var(--surface-shadow-raised)]"
    >
      <div className="flex items-start gap-2.5">
        <span className={clsx('grid size-9 shrink-0 place-items-center rounded-lg', tint, tone)}>
          <Icon aria-hidden className="size-5" strokeWidth={2} />
        </span>
        <div className="min-w-0 space-y-0.5">
          <p className="text-[15px] font-semibold leading-tight text-primary">
            {modeLabel(item.mode)}
            {item.reference && (
              <>
                {' '}
                <bdi>#{item.reference}</bdi>
              </>
            )}
          </p>
          <p className="text-xs leading-snug text-secondary">
            <bdi>{item.address}</bdi>
          </p>
          <p className={clsx('text-xs font-medium leading-snug', tone)}>
            {stateLabel}
            {item.state === 'scheduled' && Date.parse(item.nextAt) !== Date.parse(item.dueAt) && (
              <>
                {' · '}
                <FollowUpWhen at={item.nextAt} item={item} now={now} />
              </>
            )}
          </p>
        </div>
      </div>
      <FollowUpTiming item={item} now={now} />
      <FollowUpActions
        state={item.state}
        managed={managed}
        pending={pending}
        onChange={(action) => void change(action)}
      />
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

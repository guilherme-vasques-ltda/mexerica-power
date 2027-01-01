import clsx from 'clsx'
import {
  CircleAlert,
  CirclePause,
  Clock3,
  LoaderCircle,
  ScanEye,
  TriangleAlert,
} from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { mailClient } from './client'
import { mailError } from './errors'
import { draftFor } from './follow-up-draft'
import { modeLabel } from './follow-up-label'
import { FollowUpActions } from './FollowUpActions'
import { FollowUpMessage } from './FollowUpMessage'
import { FollowUpTiming, FollowUpWhen } from './FollowUpTiming'
import { mailKeys } from './keys'
import { StockNotice } from './StockNotice'

import type { Message } from '../../../shared/mexerica/mail-contract'
import type { FollowUpCard } from '../../../shared/mexerica/mail-follow-ups'
import type { FollowUpList, MailScope } from './client'
import type { FollowUpCardAction } from './FollowUpActions'

const oneHourLater = () => new Date(Date.now() + 3600000).toISOString()

const stateMarks = {
  pending: { Icon: CircleAlert, tone: 'text-link' },
  review: { Icon: ScanEye, tone: 'text-link' },
  unavailable: { Icon: TriangleAlert, tone: 'text-status-danger' },
  scheduled: { Icon: Clock3, tone: 'text-secondary' },
  paused: { Icon: CirclePause, tone: 'text-secondary' },
}

export function FollowUpCardRow({
  item,
  scope,
  managed,
  now,
  showAccount,
}: {
  item: FollowUpCard
  scope: MailScope
  managed: boolean
  now: Date
  showAccount: boolean
}) {
  const { accountId, messageId, version } = item
  const deadlineId = useId()
  const [detail, setDetail] = useState<{
    message?: Message
    checked: FollowUpCard
    listed: FollowUpCard
  }>()
  const currentDetail = detail?.checked.version === version && detail.checked.state === item.state

  if (detail && !currentDetail) setDetail(undefined)
  const source = currentDetail ? detail.message : undefined
  const checkedItem =
    currentDetail && (detail.listed === item || !detail.checked.linkedDecision)
      ? detail.checked
      : item
  const [pending, setPending] = useState<FollowUpCardAction>()
  const [reviewedCheck, setReviewedCheck] = useState<string>()
  const [draft, setDraft] = useState<string>()
  const inFlight = useRef(false)
  const opener = useRef<HTMLButtonElement>(null)
  const retry = useRef<HTMLButtonElement>(null)
  const restoreOpenFocus = useRef(false)
  const focusAfterDismiss = useRef<{ list: HTMLElement; neighbor?: HTMLElement } | undefined>(
    undefined,
  )

  useEffect(
    () => () => {
      const fallback = focusAfterDismiss.current

      if (fallback && document.activeElement === document.body) {
        const target = fallback.neighbor?.isConnected ? fallback.neighbor : fallback.list

        target.focus({ preventScroll: true })
      }
    },
    [],
  )

  useLayoutEffect(() => {
    if (pending || item.state === 'unavailable' || !restoreOpenFocus.current) return
    restoreOpenFocus.current = false
    if (document.activeElement === document.body) opener.current?.focus({ preventScroll: true })
  }, [item.state, pending])

  const change = async (action: FollowUpCardAction) => {
    if (inFlight.current) return
    inFlight.current = true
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
          const decision = {
            ...(result.state === 'review' || result.state === 'unavailable'
              ? { stockNotice: undefined }
              : {}),
            linkedDecision: result.linkedDecision,
            decisionNeedsReview: result.decisionNeedsReview,
          }

          queryClient.setQueryData<FollowUpList>(mailKeys.reminders(scope), (list) => {
            if (!list) return

            return {
              ...list,
              items: list.items.map((card) =>
                card === item || (!decision.linkedDecision && card.version === version)
                  ? { ...card, ...decision }
                  : card,
              ),
            }
          })
          if (item.stockNotice?.proof)
            await queryClient.invalidateQueries({ queryKey: mailKeys.reminders(scope) })
          setReviewedCheck(result.reviewedCheck)
          setDetail({ message: result.source, checked: { ...item, ...decision }, listed: item })

          return
        }
        setDraft(draftFor(item))
        const message = await client.message(accountId, messageId, false)

        setDetail({ message, checked: item, listed: item })

        return
      }
      await client.changeReminder(
        action === 'snooze' ? { ...key, action, until: oneHourLater() } : { ...key, action },
      )
      const active = document.activeElement

      if (action === 'retry') restoreOpenFocus.current = active === retry.current
      if (action === 'dismiss') {
        const row = opener.current?.closest('li')
        const list = row?.closest<HTMLElement>('[data-commitment-list]')

        if (row && list) {
          const neighbor = row.nextElementSibling ?? row.previousElementSibling
          const button = neighbor?.querySelector<HTMLElement>('button[aria-haspopup="menu"]')

          focusAfterDismiss.current = { list, neighbor: button ?? undefined }
        }
      }
      await queryClient.invalidateQueries({ queryKey: mailKeys.reminders(scope) })
    } catch (error) {
      mailError(t('Could not verify this conversation.'), error)
    } finally {
      inFlight.current = false
      setPending(undefined)
    }
  }

  const { Icon, tone } = stateMarks[item.state]
  const stateLabel = {
    pending: t('Needs attention'),
    unavailable: t('Could not check'),
    review: t('Review'),
    scheduled: t('Scheduled'),
    paused: t('Follow-up paused'),
  }[item.state]
  const name = modeLabel(item.mode)
  const title = item.reference ? `${name} #${item.reference}` : name
  const busy = pending !== undefined

  return (
    <>
      <FollowUpTiming item={checkedItem} now={now} deadlineId={deadlineId} teamId={scope.teamId}>
        <div className="min-w-0 space-y-0.5">
          <Button
            ref={opener}
            size="sm"
            variant="ghost"
            className="-ms-1 h-auto min-h-6 max-w-[calc(100%+0.25rem)] items-baseline justify-start gap-1 rounded-md px-1 py-0.5 text-start text-[15px] leading-tight font-semibold whitespace-normal text-primary enabled:hover:bg-transparent enabled:hover:text-link enabled:hover:underline focus-visible:text-link focus-visible:underline data-[disabled]:bg-transparent"
            disabled={busy || item.state === 'paused'}
            focusableWhenDisabled={pending === 'open'}
            aria-label={t('Open {name}', { name: title })}
            aria-describedby={deadlineId}
            aria-haspopup="dialog"
            onClick={() => void change('open')}
          >
            <span className="min-w-0 text-balance">
              {name}
              {item.reference && (
                <>
                  {' '}
                  <bdi>#{item.reference}</bdi>
                </>
              )}
            </span>
            {pending === 'open' && (
              <LoaderCircle
                aria-hidden
                className="size-3 shrink-0 self-center text-link motion-safe:animate-spin"
              />
            )}
          </Button>
          <div
            className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs leading-snug"
            aria-busy={busy}
          >
            <span
              className={clsx(
                'inline-flex min-w-0 items-start gap-1.5',
                item.state === 'unavailable' ? 'text-secondary' : tone,
              )}
            >
              <Icon aria-hidden className={clsx('mt-px size-3.5 shrink-0', tone)} />
              <span>
                {stateLabel}
                {item.state === 'scheduled' &&
                  Date.parse(item.nextAt) !== Date.parse(item.dueAt) && (
                    <>
                      {' · '}
                      <FollowUpWhen at={item.nextAt} item={item} now={now} />
                    </>
                  )}
              </span>
            </span>
            {managed && item.state === 'unavailable' && (
              <Button
                ref={retry}
                size="xs"
                variant="ghost"
                className="h-auto min-h-6 gap-1 rounded-md px-0.5 text-link enabled:hover:bg-transparent enabled:hover:text-link enabled:hover:underline focus-visible:underline data-[disabled]:bg-transparent"
                disabled={busy}
                focusableWhenDisabled={pending === 'retry'}
                onClick={() => void change('retry')}
              >
                {pending === 'retry' && (
                  <LoaderCircle aria-hidden className="size-3 shrink-0 motion-safe:animate-spin" />
                )}
                {t('Retry')}
              </Button>
            )}
          </div>
          {item.stockNotice && (
            <StockNotice
              key={JSON.stringify([item.version, item.stockNotice.proof?.revision])}
              item={item}
              scope={scope}
              disabled={busy}
              open={() => void change('open')}
            />
          )}
          {showAccount && (
            <p className="text-xs leading-snug text-tertiary">
              <bdi>{item.address}</bdi>
            </p>
          )}
        </div>
        <FollowUpActions
          deadlineId={deadlineId}
          title={title}
          state={item.state}
          pending={pending}
          onChange={(action) => void change(action)}
        />
      </FollowUpTiming>
      {source && (
        <FollowUpMessage
          source={source}
          item={checkedItem}
          scope={scope}
          managed={managed}
          reviewedCheck={reviewedCheck}
          draft={draft}
          setDraft={setDraft}
          close={() => setDetail(undefined)}
        />
      )}
    </>
  )
}

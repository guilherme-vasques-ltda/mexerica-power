import { useQuery } from '@tanstack/react-query'
import {
  BellOff,
  CalendarPlus,
  ChevronRight,
  ListChecks,
  LoaderCircle,
  MailCheck,
  ScanEye,
  TriangleAlert,
} from 'lucide-react'
import { useEffect, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { mailClient } from './client'
import { FOLLOW_UP_OPEN } from './follow-up-intent'
import { FollowUpCardRow } from './FollowUpCardRow'
import { FollowUpSource } from './FollowUpSource'
import { mailKeys } from './keys'
import { useMailState } from './queries'

import type { FollowUpCard, FollowUpIntent } from '../../../shared/mexerica/mail-follow-ups'
import type { MailScope } from './client'
import type { OpenFollowUp } from './follow-up-intent'
import type { ReactNode } from 'react'

function useFollowUps(scope: MailScope, enabled: boolean) {
  return useQuery(
    {
      queryKey: mailKeys.reminders(scope),
      queryFn: () => mailClient(scope).reminders(),
      enabled,
      gcTime: 0,
      retry: false,
      refetchInterval: 60000,
      refetchIntervalInBackground: false,
    },
    queryClient,
  )
}

function AttentionCount({ count }: { count: number }) {
  if (!count) return null

  return (
    <span className="inline-flex shrink-0 items-baseline gap-1 rounded-full bg-state-selected px-2 py-0.5 text-[11px] leading-tight font-semibold text-link">
      <span>{t('Attention')}</span> <span aria-hidden>·</span>
      <bdi className="tabular-nums">{count.toLocaleString(locale)}</bdi>
    </span>
  )
}

function commonAccount(items: FollowUpCard[]) {
  const first = items.at(0)

  if (!first) return

  if (
    items.every(
      ({ accountId, address }) => accountId === first.accountId && address === first.address,
    )
  )
    return first.address
}

function CommitmentList({
  reminders,
  scope,
  managed,
  showAccount,
}: {
  reminders: ReturnType<typeof useFollowUps>
  scope: MailScope
  managed: boolean
  showAccount: boolean
}) {
  if (reminders.isError)
    return (
      <div
        className="flex flex-wrap items-center gap-2 px-2 py-1 text-xs text-secondary"
        role="alert"
      >
        <TriangleAlert aria-hidden className="size-4 shrink-0 text-status-danger" />
        <span className="min-w-0">{t('Could not load your notices.')}</span>
        <Button
          size="xs"
          variant="secondary"
          disabled={reminders.isFetching}
          onClick={() => void reminders.refetch()}
        >
          {reminders.isFetching && (
            <LoaderCircle aria-hidden className="size-3.5 motion-safe:animate-spin" />
          )}
          {t('Retry')}
        </Button>
      </div>
    )
  if (reminders.isPending)
    return (
      <p role="status" className="flex items-center gap-2 px-2 py-1 text-xs text-secondary">
        <LoaderCircle aria-hidden className="size-4 shrink-0 motion-safe:animate-spin" />
        {t('Loading…')}
      </p>
    )
  if (reminders.data.emailNotices === false)
    return (
      <p className="flex items-start gap-2 px-2 py-1 text-xs text-secondary">
        <BellOff aria-hidden className="size-4 shrink-0" />
        {t("Turn on Email in Berga's notices first.")}
      </p>
    )
  if (!reminders.data.items.length)
    return (
      <p className="flex items-center gap-2 px-2 py-1 text-xs text-secondary">
        <ListChecks aria-hidden className="size-4 shrink-0" />
        {t('No email follow-ups')}
      </p>
    )

  const now = new Date(reminders.dataUpdatedAt)

  return (
    <ul
      aria-label={t('Email commitments')}
      className="flex flex-col divide-y divide-line-control/60"
    >
      {reminders.data.items.map((item) => (
        <FollowUpCardRow
          key={JSON.stringify([item.accountId, item.messageId])}
          scope={scope}
          item={item}
          managed={managed}
          now={now}
          showAccount={showAccount}
        />
      ))}
    </ul>
  )
}

/** Both entry points read the same private card. No second notice is generated. */
export function FollowUps({
  scope,
  compact = false,
  sessionId,
  offer,
  whenUnavailable,
}: {
  scope: MailScope
  compact?: boolean
  sessionId?: string
  offer?: FollowUpIntent
  whenUnavailable?: ReactNode
}) {
  const [open, setOpen] = useState<FollowUpIntent>()
  const state = useMailState(scope)
  const enabled =
    !state.isError && state.data?.active === true && state.data.mail.followUps === true
  const managed = state.data?.mail.managedFollowUps === true
  const reminders = useFollowUps(scope, enabled)

  useEffect(() => {
    if (!enabled || !sessionId) return
    const listen = (event: Event) => {
      const { detail } = event as CustomEvent<OpenFollowUp>

      if (detail.sessionId === sessionId) setOpen(detail.intent)
    }

    window.addEventListener(FOLLOW_UP_OPEN, listen)

    return () => window.removeEventListener(FOLLOW_UP_OPEN, listen)
  }, [enabled, sessionId])

  if (!enabled) return state.isPending || !whenUnavailable ? null : <>{whenUnavailable}</>
  const items =
    reminders.data && !reminders.isError && reminders.data.emailNotices !== false
      ? reminders.data.items
      : []
  const account = commonAccount(items)
  const needsYou = items.filter(
    (item) => item.stockNotice?.proof || (item.state !== 'scheduled' && item.state !== 'paused'),
  ).length
  const list = (
    <div
      data-commitment-list
      tabIndex={-1}
      className="outline-none focus-visible:ring-1 focus-visible:ring-line-focus"
    >
      <CommitmentList
        reminders={reminders}
        scope={scope}
        managed={managed}
        showAccount={account === undefined}
      />
    </div>
  )

  if (!compact)
    return (
      <section className="min-w-0 space-y-1.5" aria-label={t('Email commitments')}>
        <header className="space-y-0.5 px-0.5 pt-2">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
            <h3 className="flex min-w-0 items-center gap-2 text-[16px] font-semibold leading-tight text-primary [overflow-wrap:anywhere]">
              <MailCheck aria-hidden className="size-4 shrink-0 text-link" />
              <span className="text-balance">{t('Email commitments')}</span>
            </h3>
            <AttentionCount count={needsYou} />
          </div>
          {account && (
            <p className="ps-6 text-xs leading-snug text-tertiary [overflow-wrap:anywhere]">
              <bdi>{account}</bdi>
            </p>
          )}
        </header>
        {list}
      </section>
    )

  return (
    <>
      <div className="mx-3 mb-2 flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="ghost"
          className="group h-auto min-h-8 max-w-full gap-2 py-1.5 text-start whitespace-normal text-primary"
          aria-haspopup="dialog"
          onClick={() => setOpen({ action: 'list' })}
        >
          <MailCheck aria-hidden className="size-4 shrink-0 text-link" />
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 [overflow-wrap:anywhere]">
            <span>{t('Email commitments')}</span>
            <AttentionCount count={needsYou} />
          </span>
          <ChevronRight
            aria-hidden
            className="size-3.5 shrink-0 text-tertiary transition-colors duration-150 group-hover:text-link rtl:rotate-180 motion-reduce:transition-none"
          />
        </Button>
        {offer?.action === 'prepare' && (
          <Button
            size="sm"
            variant="ghost"
            className="h-auto min-h-8 max-w-full shrink-0 py-1.5 text-start whitespace-normal"
            aria-haspopup="dialog"
            onClick={() => setOpen(offer)}
          >
            <ScanEye aria-hidden className="size-4 shrink-0 text-link" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{t('Review email follow-up')}</span>
          </Button>
        )}
      </div>
      {open?.action === 'list' && (
        <Modal
          open
          title={t('Email commitments')}
          description={
            account !== undefined || needsYou > 0 ? (
              <span className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 [overflow-wrap:anywhere]">
                {account && <bdi>{account}</bdi>}
                <AttentionCount count={needsYou} />
              </span>
            ) : undefined
          }
          onClose={() => setOpen(undefined)}
          focusFirstControl={false}
          footer={
            <ModalFooter>
              <Button variant="ghost" onClick={() => setOpen({ action: 'prepare' })}>
                <CalendarPlus aria-hidden className="size-4 shrink-0 text-link" />
                {t('Reminder')}
              </Button>
            </ModalFooter>
          }
        >
          <ModalBody>{list}</ModalBody>
        </Modal>
      )}
      {open?.action === 'prepare' && (
        <FollowUpSource
          scope={scope}
          close={() => setOpen(undefined)}
          intent={open}
          managed={managed}
        />
      )}
    </>
  )
}

import { useQuery } from '@tanstack/react-query'
import {
  BellOff,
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

import type { FollowUpIntent } from '../../../shared/mexerica/mail-follow-ups'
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
    <span className="ms-auto inline-flex max-w-full items-center gap-1.5 text-xs font-semibold leading-tight text-status-attention">
      <span className="min-w-0">{t('Attention')}</span>{' '}
      <span className="grid min-h-5 min-w-5 shrink-0 place-items-center rounded-full bg-action-primary px-1 text-[11px] leading-none text-inverse tabular-nums">
        {count.toLocaleString(locale)}
      </span>
    </span>
  )
}

const summaryMark =
  'grid size-9 shrink-0 place-items-center rounded-lg bg-action-primary text-inverse'

function CommitmentList({
  reminders,
  scope,
  managed,
}: {
  reminders: ReturnType<typeof useFollowUps>
  scope: MailScope
  managed: boolean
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
    <ul aria-label={t('Email commitments')} className="space-y-2">
      {reminders.data.items.map((item) => (
        <FollowUpCardRow
          key={item.version + item.state}
          scope={scope}
          item={item}
          managed={managed}
          now={now}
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
  const items = reminders.isError ? [] : (reminders.data?.items ?? [])
  const needsYou = items.filter(
    (item) => item.state !== 'scheduled' && item.state !== 'paused',
  ).length
  const list = <CommitmentList reminders={reminders} scope={scope} managed={managed} />

  if (!compact)
    return (
      <section className="space-y-2.5" aria-label={t('Email commitments')}>
        <header className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 px-1 pb-1 pt-2">
          <div className="flex min-w-0 flex-1 basis-44 items-center gap-2.5">
            <span className={summaryMark}>
              <MailCheck aria-hidden className="size-5" />
            </span>
            <h3 className="min-w-0 text-[16px] font-semibold leading-tight text-primary text-balance [overflow-wrap:anywhere]">
              {t('Email commitments')}
            </h3>
          </div>
          <AttentionCount count={needsYou} />
        </header>
        {list}
      </section>
    )

  return (
    <>
      <div className="mx-3 mb-2 flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="secondary"
          className="group h-auto max-w-full gap-2.5 py-1.5 text-start whitespace-normal enabled:hover:bg-state-hover motion-safe:enabled:hover:-translate-y-0.5"
          aria-haspopup="dialog"
          onClick={() => setOpen({ action: 'list' })}
        >
          <span className={summaryMark}>
            <MailCheck aria-hidden className="size-5" />
          </span>
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 [overflow-wrap:anywhere]">
            <span>{t('Email commitments')}</span>
            <AttentionCount count={needsYou} />
          </span>
          <ChevronRight
            aria-hidden
            className="size-4 shrink-0 text-tertiary transition-transform duration-200 motion-safe:group-hover:translate-x-0.5 rtl:rotate-180 motion-safe:rtl:group-hover:-translate-x-0.5 motion-reduce:transition-none"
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
          onClose={() => setOpen(undefined)}
          focusFirstControl={false}
          footer={
            <ModalFooter>
              <Button variant="secondary" onClick={() => setOpen({ action: 'prepare' })}>
                {t('Reminder')}
              </Button>
            </ModalFooter>
          }
        >
          <ModalBody className="space-y-2.5">
            <AttentionCount count={needsYou} />
            {list}
          </ModalBody>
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

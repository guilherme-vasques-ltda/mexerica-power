import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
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

/** Both entry points read the same private card. No second notice is generated. */
export function FollowUps({
  scope,
  compact = false,
  sessionId,
  offer,
}: {
  scope: MailScope
  compact?: boolean
  sessionId?: string
  offer?: FollowUpIntent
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

  if (!enabled) return null
  const items = reminders.isError ? [] : (reminders.data?.items ?? [])
  const needsYou = items.filter(
    (item) => item.state !== 'scheduled' && item.state !== 'paused',
  ).length
  const list = reminders.isError ? (
    <div className="flex flex-wrap items-center gap-2 text-xs text-secondary" role="alert">
      {t('Could not load your notices.')}
      <Button size="xs" variant="secondary" onClick={() => void reminders.refetch()}>
        {t('Retry')}
      </Button>
    </div>
  ) : reminders.isPending ? (
    <p role="status" className="text-xs text-secondary">
      {t('Loading…')}
    </p>
  ) : reminders.data?.emailNotices === false ? (
    <p className="text-xs text-secondary">{t("Turn on Email in Berga's notices first.")}</p>
  ) : items.length ? (
    <ul aria-label={t('Email commitments')} className="space-y-2">
      {items.map((item) => (
        <FollowUpCardRow
          key={item.version + item.state}
          scope={scope}
          item={item}
          managed={managed}
        />
      ))}
    </ul>
  ) : (
    <p className="text-xs text-secondary">{t('No email follow-ups')}</p>
  )

  if (!compact)
    return (
      <section className="space-y-2" aria-label={t('Email commitments')}>
        <h3 className="text-sm font-medium text-primary">{t('Email commitments')}</h3>
        {list}
      </section>
    )

  return (
    <>
      <div className="mx-3 mb-2 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" onClick={() => setOpen({ action: 'list' })}>
          {t('Email commitments')}
          {needsYou ? ` (${needsYou.toLocaleString()} · ${t('Needs attention')})` : ''}
        </Button>
        {offer?.action === 'prepare' && (
          <Button size="sm" variant="ghost" onClick={() => setOpen(offer)}>
            {t('Review email follow-up')}
          </Button>
        )}
      </div>
      {open?.action === 'list' && (
        <Modal
          open
          title={t('Email commitments')}
          onClose={() => setOpen(undefined)}
          footer={
            <ModalFooter>
              <Button variant="secondary" onClick={() => setOpen({ action: 'prepare' })}>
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

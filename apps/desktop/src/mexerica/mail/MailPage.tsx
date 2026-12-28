// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Mail } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

import { EmptyState } from '../../components/EmptyState'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { mailClient } from './client'
import { mailError } from './errors'
import { Mailbox } from './Mailbox'
import { forgetMailAsk, mailAccountsAsked } from './page'
import { ListSkeleton } from './parts'
import { keepMailState, useMailState } from './queries'
import './mail.css'

import type { MailScope } from './client'
import type { ReactNode } from 'react'

export function MailPage({ teamId, userId }: { teamId: string; userId: string }) {
  const scope = useMemo(() => ({ teamId, userId }), [teamId, userId])
  const state = useMailState(scope)
  const [onAccounts] = useState(mailAccountsAsked)
  let body: ReactNode

  // Asked once: coming back to E-mail later opens the mailbox again.
  useEffect(forgetMailAsk, [])

  const unknown = state.data === undefined

  // The way to ask again stays in place while it is being asked, so the keyboard is not lost.
  if (unknown && !state.errorUpdateCount) body = <ListSkeleton />
  else if (!state.data)
    body = (
      <div className="flex flex-col items-start gap-2 p-6" role="status">
        <p className="text-secondary">
          {unknown ? t("Email didn't load.") : t("This server doesn't have Email.")}
        </p>
        {unknown && (
          <Button
            size="sm"
            variant="secondary"
            focusableWhenDisabled
            disabled={state.isFetching}
            onClick={() => void state.refetch()}
          >
            {state.isFetching ? t('Loading…') : t('Try again')}
          </Button>
        )}
      </div>
    )
  else
    body = state.data.active ? (
      <Mailbox scope={scope} onAccounts={onAccounts} />
    ) : (
      <TurnOn scope={scope} />
    )

  return <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-surface-sheet">{body}</div>
}

function TurnOn({ scope }: { scope: MailScope }) {
  const [busy, setBusy] = useState(false)
  const turnOn = async () => {
    setBusy(true)
    try {
      keepMailState(scope, await mailClient(scope).activate())
    } catch (error) {
      mailError(t("Couldn't turn Email on"), error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <EmptyState
      icon={Mail}
      title={t('Email')}
      description={t(
        'Read and answer your email inside Mexerica. Nothing is sent until you click Send.',
      )}
      primaryAction={{
        label: busy ? t('Turning on…') : t('Turn on Email'),
        onClick: () => void turnOn(),
        disabled: busy,
      }}
    />
  )
}

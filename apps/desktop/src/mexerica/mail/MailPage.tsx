// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Mail } from 'lucide-react'
import { useMemo, useState } from 'react'

import { EmptyState } from '../../components/EmptyState'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { mailClient } from './client'
import { mailError } from './errors'
import { Mailbox } from './Mailbox'
import { ListSkeleton } from './parts'
import { mailKeys, useMailState } from './queries'
import './mail.css'

import type { MailScope } from './client'

export function MailPage({ teamId, userId }: { teamId: string; userId: string }) {
  const scope = useMemo(() => ({ teamId, userId }), [teamId, userId])
  const state = useMailState(scope)
  let body = null

  if (state.isPending) body = <ListSkeleton />
  else if (state.data === undefined)
    body = (
      <div className="flex flex-col items-start gap-2 p-6" role="status">
        <p className="text-secondary">{t("Email didn't load.")}</p>
        <Button size="sm" variant="secondary" onClick={() => void state.refetch()}>
          {t('Try again')}
        </Button>
      </div>
    )
  // A server without E-mail shows nothing here, and no button leads here.
  else if (state.data)
    body = state.data.active ? <Mailbox scope={scope} /> : <TurnOn scope={scope} />

  return <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-surface-sheet">{body}</div>
}

function TurnOn({ scope }: { scope: MailScope }) {
  const [busy, setBusy] = useState(false)
  const turnOn = async () => {
    setBusy(true)
    try {
      queryClient.setQueryData(mailKeys.state(scope), await mailClient(scope).activate())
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
        'Read and answer your email inside Mexerica. Connect an account with an app password. Nothing is sent until you click Send.',
      )}
      primaryAction={{
        label: busy ? t('Turning on…') : t('Turn on Email'),
        onClick: () => void turnOn(),
        disabled: busy,
      }}
    />
  )
}

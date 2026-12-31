import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { KeyForm } from './AgentConnectForms'
import { call } from './personal-capy-queries'
import { duringCapyConnectionChange } from './personal-capy-session'

import type { Scope } from './personal-capy-queries'

export function CapyConnection({
  scope,
  connected,
  autoFocus,
}: {
  scope: Scope
  connected: boolean
  autoFocus?: boolean
}) {
  const [confirm, setConfirm] = useState(false)
  const [replace, setReplace] = useState(false)

  async function change(key?: string) {
    await duringCapyConnectionChange(() =>
      call(
        scope,
        key
          ? { kind: 'agent-connect', provider: 'capy', key }
          : { kind: 'agent-disconnect', provider: 'capy' },
      ),
    ).catch((error: unknown) =>
      toast.apiError(
        key ? t('Could not connect {service}', { service: 'Capy' }) : t('Could not disconnect'),
        error,
        {
          safeDescription: (code) =>
            code === 'agent_unauthorized'
              ? t('{service} did not accept the key. Paste a new key.', { service: 'Capy' })
              : t('Could not reach {service}. Try again in a moment.', { service: 'Capy' }),
        },
      ),
    )
  }

  if (!connected || replace)
    return (
      <div data-ph-mask="">
        <KeyForm
          provider="capy"
          busy={false}
          autoFocus={autoFocus}
          onSubmit={(key) => void change(key)}
        />
      </div>
    )

  return (
    <div className="flex flex-wrap gap-2 border-t border-line-control pt-3">
      <Button variant="ghost" size="sm" onClick={() => setReplace(true)}>
        {t('Paste a new key')}
      </Button>
      <Button variant="ghost" size="sm" onClick={() => setConfirm(true)}>
        {t('Disconnect')}
      </Button>
      <ConfirmDialog
        open={confirm}
        title={t('Disconnect {service}?', { service: 'Capy' })}
        description={t(
          'Mexerica deletes the key and stops these chats. The key still exists in {service}: delete it there too if you no longer use it.',
          { service: 'Capy' },
        )}
        confirmLabel={t('Disconnect')}
        destructive
        onConfirm={() => change()}
        onClose={() => setConfirm(false)}
      />
    </div>
  )
}

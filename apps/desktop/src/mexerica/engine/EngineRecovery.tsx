import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import type { EngineSwitch } from './contract'
import type { RuntimeInstance } from '../../types/runtime'

type Props = {
  teamId: string
  bot: string
  from: string
  choices: RuntimeInstance[]
  previous?: RuntimeInstance
  disabled?: boolean
  onRecover: (input: EngineSwitch) => Promise<unknown>
}

function available(row: RuntimeInstance) {
  const local = row.local

  if (
    row.status !== 'active' ||
    !local?.online ||
    !local.signedIn ||
    local.box ||
    local.shared ||
    local.probeError ||
    row.deletion ||
    row.notReady
  )
    return false

  return (
    (row.provider === 'mexerica-engine' && local.engine?.origin === 'embedded') ||
    (row.provider === 'opencode' && local.engine?.origin === 'external')
  )
}

function name(row: RuntimeInstance) {
  const origin =
    row.provider === 'mexerica-engine'
      ? t('Mexerica Engine — included and tested')
      : t('OpenCode — installed on this computer')

  return [row.label, origin, row.local?.engine?.version].filter(Boolean).join(' · ')
}

// No automatic recovery or generic runtime moves. The server verifies that the profile
// really disappeared before accepting the owner's explicit replacement for this Bot.
export function EngineRecovery({
  teamId,
  bot,
  from,
  choices,
  previous,
  disabled,
  onRecover,
}: Props) {
  const [pending, setPending] = useState<RuntimeInstance>()
  const signedOut =
    previous?.local?.online && previous.local.signedIn === false && !previous.local.probeError
  const reserved = previous?.status === 'active' && !signedOut
  const options = choices.filter(
    (row) =>
      row.id !== from &&
      available(row) &&
      (row.provider !== 'opencode' || !reserved || row.id === previous.id),
  )
  const selected = options.find(
    (row) =>
      pending &&
      row.id === pending.id &&
      name(row) === name(pending) &&
      row.local?.engine?.model === pending.local?.engine?.model,
  )

  return (
    <div className="space-y-2 px-3 pb-3 text-xs">
      <p role="status">{t('Engine unavailable')}</p>
      {reserved && !options.some((row) => row.id === previous.id) ? (
        <p>
          {t('Reconnect {name} or remove it in Settings to choose another OpenCode connection.', {
            name: previous.label,
          })}
        </p>
      ) : (
        options.length === 0 && <p>{t('Connect your AI')}</p>
      )}
      {options.map((row) => (
        <Button
          key={row.id}
          type="button"
          disabled={disabled}
          size="sm"
          variant="secondary"
          className="!h-auto max-w-full !whitespace-normal py-1.5 text-left [overflow-wrap:anywhere]"
          onClick={() => setPending(row)}
        >
          {t('Use {name}', { name: name(row) })}
        </Button>
      ))}
      <AppAlertDialog
        open={!!selected}
        title={t('Move to {name}?', { name: selected ? name(selected) : '' })}
        description={t(
          'The bot starts a new session. Your conversation stays here. Only this bot changes.',
        )}
        confirmLabel={t('Switch engine')}
        onClose={() => setPending(undefined)}
        onConfirm={async () => {
          if (selected && !disabled)
            await onRecover({
              teamId,
              sessionId: bot,
              fromRuntimeId: from,
              runtimeId: selected.id,
              recover: true,
            }).catch(() => {})
        }}
      />
    </div>
  )
}

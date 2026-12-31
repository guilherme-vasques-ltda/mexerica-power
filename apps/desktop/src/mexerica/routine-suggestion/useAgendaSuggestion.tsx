import { useMemo, useSyncExternalStore } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../app/localStorage'
import { viewerTimeZone } from '../../views/triggers/cronTime'
import { t } from '../../i18n'
import { dismissNextPrompt, useNextPromptOffer } from '../next-prompt/offer'

import { agendaSuggestion } from './agenda'
import { AgendaSuggestion } from './AgendaSuggestion'

import type { AgentPersistedMessage } from '../../api'
import type { AgendaScope } from './AgendaSuggestion'

function listen(onChange: () => void) {
  window.addEventListener('storage', onChange)

  return () => window.removeEventListener('storage', onChange)
}

export function useAgendaSuggestion({
  messages,
  enabled,
  ...scope
}: AgendaScope & { messages: readonly AgentPersistedMessage[]; enabled: boolean }) {
  const { userId, botId } = scope
  // Keep the current cadence as the control until the opt-in trial is evaluated.
  const trial = readLocalStorage('mexerica.agenda.distinctDays.' + userId) === '1'
  const quietKey = JSON.stringify(['agenda-quiet-until', scope.teamId, userId, botId])
  const offer = useMemo(
    () =>
      enabled
        ? agendaSuggestion(
            messages,
            userId,
            botId,
            t('Show my next automations'),
            new Date(),
            trial ? viewerTimeZone() : undefined,
          )
        : null,
    [enabled, messages, userId, botId, trial],
  )

  const choice = useNextPromptOffer(
    JSON.stringify(['agenda-repeat', scope.teamId, scope.channelId, botId]),
    offer ?? undefined,
    offer,
  )

  const quiet = useSyncExternalStore(
    listen,
    () => trial && Number(readLocalStorage(quietKey)) > Date.now(),
    () => false,
  )

  if (quiet) return null

  return choice ? (
    <AgendaSuggestion
      key={JSON.stringify([choice.scope, choice.id])}
      {...scope}
      offerId={choice.id}
      onDismiss={() => {
        if (trial) writeLocalStorage(quietKey, String(Date.now() + 14 * 86_400_000))
        dismissNextPrompt(choice)
      }}
      onSaved={() => dismissNextPrompt(choice)}
    />
  ) : null
}

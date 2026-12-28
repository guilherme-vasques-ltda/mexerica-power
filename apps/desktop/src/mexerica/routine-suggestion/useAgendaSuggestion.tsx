import { useMemo } from 'react'

import { t } from '../../i18n'
import { dismissNextPrompt, useNextPromptOffer } from '../next-prompt/offer'

import { agendaSuggestion } from './agenda'
import { AgendaSuggestion } from './AgendaSuggestion'

import type { AgentPersistedMessage } from '../../api'
import type { AgendaScope } from './AgendaSuggestion'

export function useAgendaSuggestion({
  messages,
  enabled,
  ...scope
}: AgendaScope & { messages: readonly AgentPersistedMessage[]; enabled: boolean }) {
  const { userId, botId } = scope
  const offer = useMemo(
    () =>
      enabled
        ? agendaSuggestion(messages, userId, botId, t('Show my next automations'), new Date())
        : null,
    [enabled, messages, userId, botId],
  )

  const choice = useNextPromptOffer(
    JSON.stringify(['agenda-repeat', scope.teamId, scope.channelId]),
    offer ?? undefined,
    offer,
  )

  return choice ? (
    <AgendaSuggestion
      key={JSON.stringify([choice.scope, choice.id])}
      {...scope}
      offerId={choice.id}
      onDismiss={() => dismissNextPrompt(choice)}
    />
  ) : null
}

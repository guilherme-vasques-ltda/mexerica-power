import { useQuery } from '@tanstack/react-query'
import { useContext } from 'react'

import { CardConversationContext } from '../../components/agent/panel/connectCardContext'
import { agentSessionsQuery } from '../../components/sidebar/agentSessions'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { isBotRow } from '../../lib/agentAvatarChoices'
import { queryClient } from '../../lib/query/client'

import { chatConnectBots } from './contract'

import type { FinishResult } from './finish'

/** This chat and the Bots its card may enable, this chat's Bot first. */
export function useCardBots(teamId: string) {
  const sessionId = useContext(CardConversationContext)?.sessionId ?? ''
  const rows = useQuery(agentSessionsQuery(teamId), queryClient).data ?? []

  return { sessionId, ...chatConnectBots(rows, sessionId, (row) => isBotRow(row)) }
}

/** Tells the person how finishing went; what the server confirmed, once it answered the card. */
export function finished(result: FinishResult): { bots: number; forThisBot: boolean } | null {
  if ('refused' in result) {
    toast.error(t('Could not finish connecting'), t('This Bot cannot use what you chose.'))

    return null
  }
  if ('tooManyBots' in result) {
    toast.error(
      t('Could not finish connecting'),
      t('You can choose up to {count} Bots.', { count: result.tooManyBots }),
    )

    return null
  }
  if ('saved' in result) {
    toast.error(
      t('Could not finish connecting'),
      t('It was enabled for {count} of the Bots before it failed. Check them in Bot details.', {
        count: result.saved,
      }),
    )

    return null
  }

  return { bots: result.answered.bots.length, forThisBot: result.answered.forThisBot }
}

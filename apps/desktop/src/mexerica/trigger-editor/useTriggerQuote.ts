import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'

import { triggerQuoteQuery } from './queries'

import type { AgentTriggerQuote } from '../../api/agent-trigger-types'

export function useTriggerQuote(teamId: string, triggerId: string, userId: string) {
  const client = useQueryClient()
  const latest = useRef(0)
  const [opening, setOpening] = useState<string>()
  const [view, setView] = useState<{
    teamId: string
    triggerId: string
    quote: AgentTriggerQuote
  }>()

  async function open(itemId: string, versionId: string) {
    const request = ++latest.current

    setOpening(itemId)
    const query = triggerQuoteQuery(teamId, triggerId, userId, itemId, versionId)

    try {
      const quote = await client.fetchQuery(query)

      if (request === latest.current) setView({ teamId, triggerId, quote })
    } catch (error) {
      if (request === latest.current)
        toast.apiError(t('Could not open the quote'), error, {
          fallback: t('Try again or check the job.'),
        })
      void client.invalidateQueries({
        queryKey: queryKeys.triggerItems(teamId, triggerId, userId),
        exact: true,
      })
    } finally {
      if (request === latest.current) setOpening(undefined)
    }
  }

  return {
    open,
    opening,
    quote: view?.teamId === teamId && view.triggerId === triggerId ? view.quote : undefined,
    close: () => {
      latest.current++
      setView(undefined)
    },
  }
}

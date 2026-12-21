// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMutationState, useQuery } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'

import { t } from '../../../i18n'
import { queryKeys } from '../../../lib/query/keys'
import {
  conversationTriggersQuery,
  useUpdateTrigger,
} from '../../../mexerica/trigger-editor/queries'
import { toast } from '../../ui/toast'

import type { AgentTrigger } from '../../../api/agent-trigger-types'

const empty: AgentTrigger[] = []

export function useTriggers(teamId: string, sessionId: string) {
  const { data, error, isPending } = useQuery(conversationTriggersQuery(teamId, sessionId))
  const mutation = useUpdateTrigger(teamId)
  const outage = useRef<string | null>(null)
  const pending = useMutationState({
    filters: { mutationKey: queryKeys.triggers(teamId), exact: true, status: 'pending' },
    select: (entry) => (entry.state.variables as { id?: string } | undefined)?.id,
  })

  useEffect(() => {
    const key = JSON.stringify([teamId, sessionId])

    if (error && outage.current !== key) toast.apiError(t('Could not load automations'), error)
    outage.current = error ? key : null
  }, [error, teamId, sessionId])

  function toggle(trigger: AgentTrigger, enabled: boolean) {
    if (trigger.canManage && !pending.includes(trigger.id)) {
      mutation.mutate({ id: trigger.id, patch: { enabled } })
    }
  }

  return { triggers: data ?? empty, loaded: data !== undefined, isPending, pending, toggle }
}

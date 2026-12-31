import { Collapsible } from '@base-ui/react/collapsible'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown } from 'lucide-react'
import { useEffect, useRef } from 'react'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { confirmationWaitsQuery, isRefused } from './confirmationWaits'
import { FollowConfirmationCard } from './FollowConfirmationCard'

type Props = {
  teamId: string
  /** The chat on screen; undefined when it cannot have a wait, so nothing is read. */
  sessionId: string | undefined
  streaming: boolean
}

/** The cards of the chat on screen, closest deadline first; null when there is none. */
export function useFollowConfirmation({ teamId, sessionId, streaming }: Props) {
  const userId = useCurrentUser()?.id ?? ''
  const { data, error, refetch } = useQuery(
    {
      ...confirmationWaitsQuery(teamId, userId, sessionId ?? ''),
      enabled: Boolean(sessionId),
    },
    queryClient,
  )
  // A turn that just ended may have started or moved a run.
  const wasStreaming = useRef(streaming)

  useEffect(() => {
    if (sessionId && wasStreaming.current && !streaming) void refetch()
    wasStreaming.current = streaming
  }, [sessionId, streaming, refetch])

  const [first, ...rest] = !sessionId || isRefused(error) ? [] : (data?.waits ?? [])

  if (!first) return null

  return (
    <section
      aria-label={t('Confirmation to follow')}
      className="mb-2 max-h-[40vh] space-y-1.5 overflow-y-auto"
    >
      <FollowConfirmationCard key={first.runId} teamId={teamId} wait={first} />
      {rest.length > 0 && (
        <Collapsible.Root>
          <Collapsible.Trigger className="group inline-flex cursor-pointer items-center gap-1 rounded text-start text-[12px] font-medium text-secondary outline-none hover:text-main focus-visible:ring-1 focus-visible:ring-line-focus">
            {t('More confirmations: {count}', {
              count: new Intl.NumberFormat().format(rest.length),
            })}
            <ChevronDown
              aria-hidden
              className="size-3.5 transition-transform group-data-[panel-open]:rotate-180 motion-reduce:transition-none"
            />
          </Collapsible.Trigger>
          <Collapsible.Panel className="t-acc-collapsible">
            <div className="space-y-1.5 pt-1.5">
              {rest.map((wait) => (
                <FollowConfirmationCard key={wait.runId} teamId={teamId} wait={wait} />
              ))}
            </div>
          </Collapsible.Panel>
        </Collapsible.Root>
      )}
    </section>
  )
}

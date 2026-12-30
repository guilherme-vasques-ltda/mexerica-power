import { queryOptions, useQuery } from '@tanstack/react-query'

import { Button } from '../../components/ui/button'
import { useAgentRuntimeStates } from '../../lib/agentRuntimeStates'
import { useInboxQuestions } from '../../views/inbox/useInboxQuestions'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { BergaError, request } from './client'
import { isRaw } from './parse-raw'
import { parseRequest } from './parse-request'
import { RequestStepRow } from './RequestStepRow'
import { RequestWork } from './RequestWork'
import { annotateRequestAttention } from './tower-model'

function deliveryQuery(teamId: string, userId: string, origin: string, id: string) {
  return queryOptions({
    queryKey: [...queryKeys.team(teamId), 'berga', userId, 'delivery', origin, id],
    queryFn: async () => {
      const raw = await request(teamId, { kind: 'deliveryRequest', id, origin })
      const result = isRaw(raw) ? parseRequest(raw, true) : null

      if (!result || result.id !== id || result.originSessionId !== origin)
        throw new Error('Invalid Berga request')

      return result
    },
    refetchInterval: (query) => (query.state.data?.canStop ? 30_000 : false),
  })
}

const unknownBot = () => undefined

export function BergaRequestCard({
  teamId,
  userId,
  origin,
  requestId,
  visible,
  onOpenSession,
}: {
  teamId: string
  userId: string
  origin: string
  requestId: string
  visible: boolean
  onOpenSession?: (id: string) => void
}) {
  const query = useQuery(
    { ...deliveryQuery(teamId, userId, origin, requestId), enabled: visible },
    queryClient,
  )
  const runtimes = useAgentRuntimeStates()
  const questions = useInboxQuestions(teamId)
  const error = query.error

  if (error instanceof BergaError && [401, 403, 404].includes(error.status)) return null
  if (!query.data && query.isPending) return <div aria-busy>{t('Loading…')}</div>
  if (query.isError)
    return (
      <div className="flex items-center gap-2 text-xs text-secondary">
        {t('Could not load the request.')}
        <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
          {t('Retry')}
        </Button>
      </div>
    )
  if (!query.data) return null
  const waiting = new Set((questions ?? []).map(({ conversation }) => conversation.sessionId))
  const result = annotateRequestAttention(query.data, runtimes, waiting)
  const identity = JSON.stringify([teamId, userId, origin, requestId])

  return (
    <article className="mt-3 rounded-xl bg-surface-muted p-3">
      <p className="mb-3 break-words text-[14px] font-semibold text-primary">
        {result.title || t('Untitled')}
      </p>
      <RequestWork
        key={identity}
        request={result}
        identity={identity}
        focusEnabled={result.focusPending === true}
        autoFocus={false}
        renderStep={({ step, index }, focusable, onFocusDependency) => (
          <RequestStepRow
            key={index}
            {...{ step, index, focusable, onFocusDependency, onOpenSession }}
            steps={result.steps}
            botName={unknownBot}
          />
        )}
      />
    </article>
  )
}

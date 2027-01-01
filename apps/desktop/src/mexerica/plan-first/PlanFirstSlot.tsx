import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { Button } from '../../components/ui/button'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { PocketActions } from '../pocket/Pocket'
import { PocketCard } from '../pocket/PocketCard'
import { PocketError } from '../pocket/PocketFacts'
import { knownConversationWorktree } from '../project-workspaces/projectWorkspaceClient'

import { finishPlanCopy } from './prepare'

import type { PlanDecision, PlanFirst } from '../../../shared/mexerica/plan-first'

const REREAD_MS = 60 * 1000

type Props = {
  sessionId: string
  teamId: string | undefined
  streaming: boolean
  /** Sends the person's words in this conversation. */
  onSend: (text: string) => unknown
}

/** Above the composer, while a request waits for its plan: what is held, and the person's answer. */
export function PlanFirstSlot(props: Props) {
  const { sessionId, teamId, streaming } = props
  const user = useCurrentUser()
  const client = useQueryClient()
  const key = ['user', user?.id, 'mexerica-plan-first', sessionId] as const
  const {
    data: plan,
    isError,
    refetch,
  } = useQuery({
    queryKey: key,
    queryFn: () => window.api.mexericaPlanFirst(sessionId, teamId),
    staleTime: 0,
    refetchInterval: (query) =>
      query.state.data && query.state.data.stage !== 'approved' ? REREAD_MS : false,
    retry: 1,
  })

  useEffect(() => {
    void refetch()
  }, [streaming, refetch])
  // The app closed between the approval and the end of the copy.
  useEffect(() => {
    if (plan?.stage === 'approved' && teamId && knownConversationWorktree(teamId, sessionId))
      void finishPlanCopy(teamId, sessionId)
  }, [plan?.stage, teamId, sessionId])
  if (isError && plan === undefined)
    return (
      <p role="status" className="mx-3 mb-2 flex items-center gap-2 text-xs text-secondary">
        {t('Could not check whether a plan is waiting for you.')}
        <Button variant="ghost" size="sm" onClick={() => void refetch()}>
          {t('Try again')}
        </Button>
      </p>
    )
  if (!plan || plan.stage === 'approved') return null
  if (streaming)
    return (
      <p role="status" className="mx-3 mb-2 text-xs text-secondary">
        {t('Only reading. Nothing changes until you approve the plan.')}
      </p>
    )
  // Still planning with no reply running: it failed or was stopped before a plan was written.
  if (plan.stage !== 'waiting')
    return (
      <p role="status" className="mx-3 mb-2 text-xs text-secondary">
        {t('Nothing was changed. Write a message to ask for another plan.')}
      </p>
    )

  return (
    <PlanFirstCard
      key={plan.version}
      {...props}
      plan={plan}
      onSettled={(stage) => {
        client.setQueryData(key, { version: plan.version, stage } satisfies PlanFirst)
      }}
      onChanged={() => void refetch()}
    />
  )
}

export function PlanFirstCard({
  sessionId,
  teamId,
  onSend,
  plan,
  onSettled,
  onChanged,
}: Props & {
  plan: PlanFirst
  onSettled: (stage: PlanFirst['stage']) => void
  onChanged: () => void
}) {
  const [working, setWorking] = useState(false)
  const [changing, setChanging] = useState(false)
  const [wish, setWish] = useState('')
  const [failure, setFailure] = useState<string | null>(null)

  const decide = async (decision: PlanDecision) => {
    if (working) return
    setWorking(true)
    setFailure(null)
    const result = await window.api
      .mexericaDecidePlanFirst(sessionId, decision, plan.version, teamId)
      .catch(() => 'failed' as const)

    if (result !== 'done') {
      setWorking(false)
      setFailure(
        result === 'changed'
          ? t('The plan changed or was already decided. Read it again.')
          : t('Could not send your answer. Try again.'),
      )
      if (result === 'changed') onChanged()

      return
    }
    if (decision === 'approve') {
      if (teamId) await finishPlanCopy(teamId, sessionId)
      onSettled('approved')
      onSend(t('Approved. Do only what is in the plan.'))
    } else onSettled('abandoned')
  }
  const ask = () => {
    const text = wish.trim()

    if (!text) {
      setFailure(t('Say what to change.'))

      return
    }
    setFailure(null)
    onSettled('planning')
    onSend(text)
  }

  return (
    <PocketCard
      agentId={null}
      className="mx-3 mb-2"
      title={
        plan.version > 1
          ? t('Plan, version {version}: waiting for you', { version: String(plan.version) })
          : t('The plan is waiting for you')
      }
      why={t('Nothing was changed so far.')}
    >
      {changing ? (
        <>
          <label className="block text-[13px] text-main">
            {t('What do you want different?')}
            <textarea
              autoFocus
              rows={3}
              value={wish}
              onChange={(event) => {
                setWish(event.target.value)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setChanging(false)
                if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) ask()
              }}
              className="mt-1 w-full resize-y rounded-lg bg-surface-sunken p-2 text-main outline-none focus-visible:ring-1 focus-visible:ring-line-focus"
            />
          </label>
          <PocketActions>
            <Button variant="primary" size="sm" onClick={ask}>
              {t('Ask for a new plan')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setChanging(false)
                setFailure(null)
              }}
            >
              {t('Back to the plan')}
            </Button>
          </PocketActions>
        </>
      ) : (
        <PocketActions>
          <Button
            variant="primary"
            size="sm"
            disabled={working}
            onClick={() => void decide('approve')}
          >
            {t('Approve and do it')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={working}
            onClick={() => {
              setChanging(true)
              setFailure(null)
            }}
          >
            {t('Change the plan')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={working}
            onClick={() => void decide('abandon')}
          >
            {t('Give up')}
          </Button>
        </PocketActions>
      )}
      {failure && <PocketError>{failure}</PocketError>}
    </PocketCard>
  )
}

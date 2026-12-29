import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { openInApp } from '../../app/workspace/openInApp'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { emptyNavigation, pageLocationForNavigation } from '../../lib/appRoutes'
import { queryClient } from '../../lib/query/client'

import { askHome } from '../home/client'

import { GoalCard } from './GoalCard'
import { GoalForm } from './GoalForm'
import { currentGoalDistance } from './goal-number'
import { goalKey, goalsQuery } from './queries'

import type { GoalOperation } from './contract'

export function GoalsPanel({
  teamId,
  userId,
  sessions,
  onOpen,
  sessionId,
  attentionOnly,
}: {
  teamId: string
  userId: string
  sessions: { sessionId: string; title: string }[]
  onOpen: (sessionId: string) => void
  sessionId?: string
  attentionOnly?: boolean
}) {
  const read = useQuery(goalsQuery(teamId, userId), queryClient)
  const [creating, setCreating] = useState(false)
  const mutate = useMutation(
    {
      mutationFn: (op: GoalOperation) => askHome(teamId, op),
      onSuccess: async () => {
        setCreating(false)
        await queryClient.invalidateQueries({ queryKey: goalKey(teamId, userId) })
      },
      onError: (error: unknown) =>
        toast.apiError(t('Could not save'), error, {
          fallback: t('Check your connection and try again.'),
        }),
    },
    queryClient,
  )
  const result = read.isError ? undefined : read.data

  if (result === null) return null
  const visible =
    result?.goals.filter((row) => {
      if (sessionId && row.sessionId !== sessionId) return false

      return (
        !attentionOnly ||
        (row.status !== 'closed' &&
          (row.stagnant ||
            row.history.at(-1)?.value === null ||
            (row.status === 'active' && currentGoalDistance(row) === 0) ||
            (row.status === 'expired' && (!row.deadlineVerified || row.remaining !== 0))))
      )
    }) ?? []

  if (attentionOnly && visible.length === 0 && !read.isError) return null
  const tasksHref = pageLocationForNavigation(
    emptyNavigation({ kind: 'team', teamId }, 'team.personalTasks'),
  ).href

  return (
    <section aria-label={t('Goals')} className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <h2 className="text-sm font-semibold text-primary">{t('Goals')}</h2>
        {visible.some(({ source }) => source.kind === 'overdue') && (
          <Button variant="ghost" size="sm" onClick={() => openInApp(tasksHref)}>
            {t('My tasks')}
          </Button>
        )}
        {Boolean(!attentionOnly && result && sessions.length) && (
          <Button variant="secondary" size="sm" onClick={() => setCreating(true)}>
            {t('Add')}
          </Button>
        )}
      </div>
      {read.isPending && <p role="status">{t('Loading…')}</p>}
      {read.isError && (
        <Button variant="secondary" size="sm" onClick={() => void read.refetch()}>
          {t('Retry')}
        </Button>
      )}
      {result &&
        (visible.length ? (
          <ul className="space-y-2">
            {visible.map((row) => (
              <GoalCard
                key={JSON.stringify([teamId, userId, row.id])}
                row={row}
                sources={result.sources}
                busy={mutate.isPending}
                agent={sessions.find(({ sessionId }) => row.sessionId === sessionId)?.title}
                onOpen={() => onOpen(row.sessionId)}
                onAct={(command) => mutate.mutate({ kind: 'commandGoal', goalId: row.id, command })}
              />
            ))}
          </ul>
        ) : (
          <p className="text-[13px] text-secondary">{t('No goals yet.')}</p>
        ))}
      {creating && result && (
        <GoalForm
          choices={sessions}
          sources={result.sources}
          pending={mutate.isPending}
          onSave={(goal) => mutate.mutate({ kind: 'createGoal', goal })}
          onClose={() => setCreating(false)}
        />
      )}
    </section>
  )
}

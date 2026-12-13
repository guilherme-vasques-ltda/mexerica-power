// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useState } from 'react'

import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { t } from '../../i18n'
import { isBotRow } from '../../lib/agentAvatarChoices'

import { visiblePlans, planCardKey } from './model'
import { PluginPlanCard } from './PlanCard'
import { usePlugins } from './queries'

/** Mounted only in an owned Bot's private chat. A scoped list is the sole source of cards. */
export function ChatPluginPlans({
  teamId,
  sessionId,
  botId,
  visible,
  responseRevision,
}: {
  teamId: string
  sessionId: string
  botId: string
  visible: boolean
  responseRevision: string
}) {
  const plugins = usePlugins(teamId, sessionId, visible)
  const revision = useAgentSessions(teamId).data?.find(
    (row) => row.sessionId === botId,
  )?.transcriptUpdatedAt
  const { refetch } = plugins

  useEffect(() => {
    if (visible) void refetch()
  }, [visible, responseRevision, revision, refetch])
  const snapshot = plugins.data
  const [history, setHistory] = useState(false)
  const plans = snapshot?.plans.filter((plan) => plan.botId === botId) ?? []
  const shown = visiblePlans(plans, history)

  if (!snapshot?.plans.length) return null

  return (
    <div className="space-y-4 px-0 py-4 @[480px]:px-[2.375rem]" aria-label={t('Development plans')}>
      {(plugins.error || plugins.mutation.error) && (
        <p role="alert" className="text-sm text-error">
          {t('Could not update the plan. Refresh before confirming.')}{' '}
          <button onClick={() => void plugins.refetch()}>{t('Refresh')}</button>
        </p>
      )}
      {shown.map((plan) => (
        <PluginPlanCard
          key={planCardKey(plan)}
          plan={plan}
          destinations={snapshot.destinations}
          busy={plugins.mutation.isPending}
          stale={Boolean(plugins.error)}
          onOperation={(op) => plugins.mutation.mutateAsync(op)}
        />
      ))}
      {plans.length > visiblePlans(plans, false).length && (
        <button className="plugin-button" onClick={() => setHistory(!history)}>
          {history ? t('Hide older plans') : t('Show older plans')}
        </button>
      )}
    </div>
  )
}

/** The legacy direct transcript is eligible only when its listed row is an owned Bot. */
export function DirectBotPluginPlans(props: {
  teamId: string
  sessionId: string
  visible: boolean
  responseRevision: string
}) {
  const row = useAgentSessions(props.teamId).data?.find(
    (item) => item.sessionId === props.sessionId,
  )

  return row?.isOwner && isBotRow(row) ? (
    <ChatPluginPlans {...props} botId={props.sessionId} />
  ) : null
}

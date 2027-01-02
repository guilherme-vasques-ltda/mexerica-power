// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useMemo } from 'react'

import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { useStableCallback } from '../../hooks/useStableCallback'
import { t } from '../../i18n'

import { planCardKey, pinnedPlan } from './model'
import { PluginPlanCard } from './PlanCard'
import { PluginPlanRow } from './PlanRow'
import { usePlugins } from './queries'

import type { Plan, PluginOp } from './contract'
import type { TimelineRow } from '../../components/channels/ChannelMessages'
import type { ReactNode } from 'react'

export type ChatPlansProps = {
  teamId: string
  sessionId: string
  botId: string
  visible: boolean
  responseRevision: string
}

const NO_ROWS: TimelineRow[] = []

/** Only for an owned Bot's private chat. A scoped list is the sole source of cards. */
export function useChatPlans(
  { teamId, sessionId, botId, visible, responseRevision }: ChatPlansProps,
  enabled = true,
) {
  const plugins = usePlugins(teamId, sessionId, visible && enabled)
  const revision = useAgentSessions(teamId).data?.find(
    (row) => row.sessionId === botId,
  )?.transcriptUpdatedAt
  const { refetch } = plugins

  useEffect(() => {
    if (visible && enabled) void refetch()
  }, [visible, enabled, responseRevision, revision, refetch])
  const snapshot = enabled ? plugins.data : undefined
  const plans = useMemo(
    () => snapshot?.plans.filter((plan) => plan.botId === botId) ?? [],
    [snapshot, botId],
  )
  const onOperation = useStableCallback((op: PluginOp) => plugins.mutation.mutateAsync(op))
  const busy = plugins.mutation.isPending
  const stale = Boolean(plugins.error)
  const destinations = snapshot?.destinations
  const row = (plan: Plan) =>
    destinations && (
      <PluginPlanRow
        key={plan.id}
        plan={plan}
        destinations={destinations}
        busy={busy}
        stale={stale}
        onOperation={onOperation}
      />
    )
  const failed = Boolean(plugins.error ?? plugins.mutation.error)
  const pending = (shown: Plan[], extra?: ReactNode) =>
    destinations && plans.length > 0 && (shown.length > 0 || failed) ? (
      <div
        className="space-y-4 px-0 py-4 @[480px]:px-[2.375rem]"
        aria-label={t('Development plans')}
      >
        {failed && (
          <p role="alert" className="text-sm text-error">
            {t('Could not update the plan. Refresh before confirming.')}{' '}
            <button onClick={() => void plugins.refetch()}>{t('Refresh')}</button>
          </p>
        )}
        {shown.map((plan) =>
          pinnedPlan(plan) ? (
            <PluginPlanCard
              key={planCardKey(plan)}
              plan={plan}
              destinations={destinations}
              busy={busy}
              stale={stale}
              onOperation={onOperation}
            />
          ) : (
            row(plan)
          ),
        )}
        {extra}
      </div>
    ) : null

  return { plans, destinations, busy, stale, onOperation, row, pending }
}

/**
 * A Bot's chat (a channel): a plan waiting for confirmation stays above the composer; once
 * sent, finished or cancelled it becomes a line of the timeline, where it was proposed.
 */
export function useChannelPluginPlans(props: ChatPlansProps, enabled: boolean) {
  const { plans, destinations, busy, stale, onOperation, pending } = useChatPlans(props, enabled)
  const rows = useMemo(
    () =>
      destinations
        ? plans
            .filter((plan) => !pinnedPlan(plan))
            .map((plan) => ({
              at: Date.parse(plan.createdAt),
              key: `plugin-plan-${plan.id}`,
              node: (
                <div className="px-0 @[480px]:px-[2.375rem]">
                  <PluginPlanRow
                    plan={plan}
                    destinations={destinations}
                    busy={busy}
                    stale={stale}
                    onOperation={onOperation}
                  />
                </div>
              ),
            }))
        : NO_ROWS,
    [plans, destinations, busy, stale, onOperation],
  )

  return { rows, pinned: pending(plans.filter(pinnedPlan)) }
}

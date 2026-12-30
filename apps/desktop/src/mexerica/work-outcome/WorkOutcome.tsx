import { Collapsible } from '@base-ui/react/collapsible'
import { ChevronRight, CircleAlert, ListChecks } from 'lucide-react'
import { useEffect, useState } from 'react'

import { disclosureControlClass } from '../../components/agent/panel/partChrome'
import { t } from '../../i18n'
import { useActivityDetailLevel } from '../activity-detail/preference'
import { summaryLabel } from '../bot-plan/labels'
import { PlanChecklistItems } from '../bot-plan/PlanChecklist'
import { ChangesCard } from '../chat/checkpoints'
import { useReplyTurns } from '../chat/checkpoints/useReplyTurns'
import { rowLabel } from '../run-proof/labels'
import { ProofDetails } from '../run-proof/ProofLine'

import { outcomeOf, workActivity } from './outcome'

import type { Message, Tab } from '../../components/agent/panel/model'
import type { FileTransferGroup } from '../../types'
import type { PlanSnapshot } from '../bot-plan/plan'
import type { ReactNode } from 'react'

type Props = {
  tab: Tab
  message: Message
  turn: readonly Message[]
  plan: PlanSnapshot | null
  groups?: readonly FileTransferGroup[]
  live: boolean
  results: ReactNode
  fallback: ReactNode
}

export function WorkOutcome({ tab, message, turn, plan, groups, live, results, fallback }: Props) {
  const level = useActivityDetailLevel()
  const checkpoints = useReplyTurns(tab, message.id)
  const activity = workActivity(turn, tab.runtimeState)
  const [sawBackground, rememberBackground] = useState(false)

  useEffect(() => {
    if (activity.background) rememberBackground(true)
  }, [activity.background])

  const now = Date.now()
  const available = (group: FileTransferGroup) =>
    (group.status === 'ready' || group.status === 'partial') && Date.parse(group.expiresAt) > now
  const missingFiles =
    !live &&
    groups?.some(
      (group) =>
        !available(group) ||
        group.status === 'partial' ||
        group.files.some((file) => file.status !== 'ready'),
    )
  const model = outcomeOf(
    message,
    plan,
    { ...activity, background: activity.background || sawBackground },
    {
      checkpoint: checkpoints.length > 0,
      changedFiles: !live && checkpoints.some((turn) => !turn.undone),
      readyFiles:
        !live &&
        (groups?.some(
          (group) => available(group) && group.files.some((file) => file.status === 'ready'),
        ) ??
          false),
      live,
    },
  )

  if (!model.useful)
    return (
      <>
        {results}
        {fallback}
      </>
    )

  const needsReview = model.alerts.length > 0 || model.left || activity.stopped || missingFiles
  const title = live
    ? activity.waiting
      ? t('Waiting for you')
      : t('Working…')
    : model.confirmed && needsReview
      ? t('Partial result')
      : activity.stopped
        ? t('Stopped')
        : model.confirmed
          ? t('Outcome')
          : activity.handoff && !needsReview
            ? t('Delegation requested')
            : t('Result not recorded')
  const Icon = needsReview && !live ? CircleAlert : ListChecks
  const highlights = [...model.alerts, ...model.results]
  const details = [...highlights, ...(level === 'zen' ? [] : model.details)]
  const hasDetails = Boolean(plan?.items.length || details.length)
  const progress = model.progress

  return (
    <section data-work-outcome="" className="mt-3 space-y-2">
      <div className="rounded-xl bg-surface-muted px-3 py-2.5">
        <div className="flex items-start gap-2">
          <Icon
            aria-hidden
            className={`mt-0.5 size-4 shrink-0 ${needsReview && !live ? 'text-status-warning' : 'text-tertiary'}`}
          />
          <div className="min-w-0 flex-1">
            <div role="status" className="space-y-1">
              <p className="text-[13px] font-medium text-main">{title}</p>
              {highlights.length > 0 && (
                <p className="text-xs text-secondary">{highlights.map(rowLabel).join(' · ')}</p>
              )}
              {!live && model.skipped > 0 && (
                <p className="text-xs text-secondary">
                  {t('Skipped')}: {model.skipped}
                </p>
              )}
              {progress && (progress.total > 0 || progress.partial) ? (
                <p className="text-xs text-secondary">
                  {t('Checklist')} · {summaryLabel(progress)}
                </p>
              ) : (
                live &&
                activity.steps > 0 && (
                  <p className="text-xs text-secondary">
                    {t('{count} steps so far', { count: activity.steps })}
                  </p>
                )
              )}
            </div>
            {hasDetails && (
              <Collapsible.Root className="mt-1.5 text-xs">
                <Collapsible.Trigger
                  className={`${disclosureControlClass} group flex items-center gap-1.5 text-start text-secondary hover:text-main`}
                >
                  {t('How it was done')}
                  <ChevronRight
                    aria-hidden
                    className="size-3.5 group-data-[panel-open]:rotate-90 rtl:-scale-x-100"
                  />
                </Collapsible.Trigger>
                <Collapsible.Panel className="t-acc-collapsible">
                  <div className="mt-1.5 space-y-2">
                    {details.length > 0 && <ProofDetails rows={details} summarized={highlights} />}
                    {plan && <PlanChecklistItems items={plan.items} />}
                  </div>
                </Collapsible.Panel>
              </Collapsible.Root>
            )}
          </div>
        </div>
      </div>
      {results}
      <ChangesCard tab={tab} message={message} />
    </section>
  )
}

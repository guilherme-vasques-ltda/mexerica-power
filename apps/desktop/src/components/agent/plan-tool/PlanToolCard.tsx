// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { memo, useMemo, useRef, useState } from 'react'

import { useCitationDraftKey } from '../../../mexerica/citations/citationContext'
import { SelectionCiteToolbar } from '../../../mexerica/citations/SelectionCiteToolbar'

import { PlanHeader } from './PlanHeader'
import {
  PlanCostView,
  PlanDatabaseActionView,
  PlanDecisionsView,
  PlanRiskView,
} from './planSections'
import { PlanStepsList } from './PlanStepView'
import { PlanBuildingView, PlanExecutionErrorView, PlanExecutionPreparingView } from './statusViews'

import type { CommandStatus } from './planData'
import type { PlanLifecycleStatus } from '../../../api'
import type { PlanPayload } from '../planPayload'

type Props = {
  payload: PlanPayload
  /**
   * Linear status per command, in the order they appear in the plan
   * (step → job → command). When provided the card renders a live "todo
   * list" with status icons; jobs/steps inherit their status from the
   * commands beneath them.
   */
  progress?: CommandStatus[]
  /** Lifecycle status of the persisted plan. When set, a status badge renders
   *  in the header next to the plan number. Absent for legacy plans. */
  status?: PlanLifecycleStatus
  executionError?: string
  /**
   * When true, drops the outer rounded card chrome (border, background,
   * vertical margin). Use this when the card lives inside another container
   * that already provides its own framing — e.g. the page-mode side pane —
   * to avoid a double border.
   */
  embedded?: boolean
  /**
   * Optional control rendered top-right in the card header — used for the
   * inline ↔ side-pane layout toggle. Kept as a slot so PlanTool stays
   * presentational and doesn't know about layout state.
   */
  headerAction?: React.ReactNode
  /** When true, show a fold/expand chevron in the header that collapses the
   *  card down to just its header. For inline cards in the conversation. */
  foldable?: boolean
}

export const PlanTool = memo(function PlanTool({
  payload,
  progress,
  status,
  executionError,
  embedded = false,
  headerAction,
  foldable = false,
}: Props) {
  const [folded, setFolded] = useState(foldable)
  const draftKey = useCitationDraftKey()
  const rootRef = useRef<HTMLDivElement | null>(null)
  const totalJobs = useMemo(
    () => payload.steps.reduce((sum, step) => sum + step.jobs.length, 0),
    [payload.steps],
  )
  const totalCommands = useMemo(
    () =>
      payload.steps.reduce(
        (sum, step) => sum + step.jobs.reduce((jSum, job) => jSum + (job.commands?.length ?? 0), 0),
        0,
      ),
    [payload.steps],
  )
  const isPreparingExecution =
    status === 'executing' &&
    totalCommands > 0 &&
    (!progress || progress.length === 0 || progress.every((item) => item === 'pending'))
  const planComplete = Boolean(
    payload.steps.length > 0 && payload.cost && payload.risk && payload.risk.mitigations.length > 0,
  )
  const showBuildingPlan = status === 'proposed' && !planComplete

  const stepsOl = <PlanStepsList steps={payload.steps} progress={progress} />

  const body = (
    <>
      {showBuildingPlan && <PlanBuildingView payload={payload} />}

      {payload.decisions && payload.decisions.length > 0 && (
        <PlanDecisionsView decisions={payload.decisions} />
      )}

      {payload.databaseActions?.map((action) => (
        <PlanDatabaseActionView key={action.id} action={action} />
      ))}

      {isPreparingExecution && <PlanExecutionPreparingView />}

      {status === 'failed' && executionError && <PlanExecutionErrorView message={executionError} />}

      {stepsOl}

      {(payload.cost || payload.risk) && (
        <div className="border-t border-line-control/70 divide-y divide-line-control/60">
          {payload.cost && <PlanCostView cost={payload.cost} />}
          {payload.risk && <PlanRiskView risk={payload.risk} />}
        </div>
      )}
    </>
  )

  const header = (
    <PlanHeader
      payload={payload}
      status={status}
      totalJobs={totalJobs}
      totalCommands={totalCommands}
      foldable={foldable}
      folded={folded}
      onToggleFold={() => setFolded((v) => !v)}
      headerAction={headerAction}
    />
  )

  return (
    <div
      ref={rootRef}
      className={clsx(
        'overflow-hidden',
        embedded
          ? 'flex h-full min-h-0 flex-col'
          : 'my-2 rounded-lg border border-line-control bg-surface-muted',
      )}
    >
      {header}

      {/* card-resize: collapse the body to/from auto height. Always mounted so
          the grid-rows tween has something to animate. */}
      {foldable ? (
        <div className="t-collapse" data-open={!folded} inert={folded}>
          <div className="t-collapse-inner">{body}</div>
        </div>
      ) : embedded ? (
        <div className="t-scroll-fade min-h-0 flex-1 overflow-auto scrollbar-thin">{body}</div>
      ) : (
        body
      )}
      <SelectionCiteToolbar
        rootRef={rootRef}
        draftKey={draftKey}
        target={{ kind: 'plan', planTitle: payload.title }}
        active={!folded}
      />
    </div>
  )
})

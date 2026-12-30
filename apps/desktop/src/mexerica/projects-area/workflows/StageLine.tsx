import { Collapsible } from '@base-ui/react/collapsible'
import clsx from 'clsx'
import { Check, ChevronDown, Clock, Loader2, UserCheck, X } from 'lucide-react'

import { t } from '../../../i18n'

import { ConfirmationDetails } from './ConfirmationDetails'
import { confirmationStatusLabel, runDateLabel, stageStateLabel } from './labels'
import { isOpenRun } from './model'
import { confirmationStageState, stageStates } from './stage-state'

import type { WorkflowReceipt, WorkflowRun, WorkflowStage } from './model'
import type { StageState } from './stage-state'
import type { ReactNode } from 'react'

const DONE: ReadonlySet<StageState> = new Set(['done', 'confirmed', 'repair_confirmed'])
const FAILED: ReadonlySet<StageState> = new Set([
  'failed',
  'repair_broken',
  'repair_failed',
  'repair_undo_blocked',
  'repair_undo_failed',
])
const WAITING: ReadonlySet<StageState> = new Set(['waiting', 'repair_awaiting'])
const WORKING: ReadonlySet<StageState> = new Set([
  'may_finish',
  'repair_executing',
  'repair_undoing',
])
/** Going on, but nothing works on it right now: the run waits for the world. */
const STANDING: ReadonlySet<StageState> = new Set([
  'current',
  'repair_uncertain',
  'repair_watching',
])

function StageIcon({ state, running }: { state: StageState; running: boolean }) {
  if (DONE.has(state))
    return <Check className="size-4 text-status-success" strokeWidth={2} aria-hidden />
  if (FAILED.has(state))
    return <X className="size-4 text-status-danger" strokeWidth={2} aria-hidden />
  if (WAITING.has(state))
    return <UserCheck className="size-4 text-status-attention" strokeWidth={1.8} aria-hidden />
  if (state === 'finished')
    return <Check className="size-4 text-tertiary" strokeWidth={2} aria-hidden />
  if (WORKING.has(state) || (state === 'current' && running))
    return (
      <Loader2
        className="size-4 animate-spin text-secondary motion-reduce:animate-none"
        strokeWidth={2}
        aria-hidden
      />
    )
  if (STANDING.has(state))
    return (
      <span className="flex size-4 items-center justify-center text-secondary" aria-hidden>
        <span className="size-2 rounded-full bg-current" />
      </span>
    )

  return (
    <span className="flex size-4 items-center justify-center text-tertiary" aria-hidden>
      <span className="size-2.5 rounded-full border border-current" />
    </span>
  )
}

function stateTextClass(state: StageState): string {
  if (FAILED.has(state)) return 'text-status-danger'
  if (WAITING.has(state)) return 'text-status-attention'

  return 'text-tertiary'
}

function confirmationStageLabel(status: NonNullable<ReturnType<typeof confirmationStageState>>) {
  if (status === 'waiting') return t('Waiting for external confirmation')
  if (status === 'resumed') return t('Resumed automatically')

  return confirmationStatusLabel(status)
}

function approvalAwareStageLabel(state: StageState, paused: boolean) {
  if (state === 'waiting') return t('Waiting for a person to approve')

  return stageStateLabel(state, paused)
}

function missingText(receipt?: WorkflowReceipt): string {
  if (!receipt) return t('Result not recorded')

  return receipt.status === 'withheld' ? t('Result withheld') : t('No output.')
}

/** Expand inside the step, without changing the run or requesting the result again. */
function StepResult({ receipt, children }: { receipt?: WorkflowReceipt; children: ReactNode }) {
  const when = receipt && (
    <time dateTime={receipt.at} className="text-[12px] tabular-nums text-tertiary">
      {runDateLabel(receipt.at)}
    </time>
  )

  if (receipt?.status !== 'recorded')
    return (
      <>
        {children}
        {when}
        <span className="text-[12px] text-tertiary">{missingText(receipt)}</span>
      </>
    )

  return (
    <Collapsible.Root className="min-w-0 flex-1">
      <Collapsible.Trigger className="group flex w-full cursor-pointer flex-wrap items-baseline gap-x-2 rounded text-start outline-none hover:text-main focus-visible:ring-1 focus-visible:ring-line-focus">
        {children}
        {when}
        <span className="inline-flex items-center gap-1 text-[12px] font-medium">
          {t('View result')}
          <ChevronDown
            aria-hidden
            className="size-3.5 transition-transform group-data-[panel-open]:rotate-180 motion-reduce:transition-none"
          />
        </span>
      </Collapsible.Trigger>
      <Collapsible.Panel className="t-acc-collapsible">
        <p
          dir="auto"
          className="mt-1.5 max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-[12.5px] leading-relaxed text-secondary"
        >
          {receipt.output}
        </p>
      </Collapsible.Panel>
    </Collapsible.Root>
  )
}

/** A run's stages in order: what is done, where it is, what waits for a person and what failed. */
export function StageLine({
  stages,
  run,
  botNames = {},
}: {
  stages: readonly WorkflowStage[]
  run: Pick<
    WorkflowRun,
    | 'status'
    | 'stageIndex'
    | 'cancelledStage'
    | 'repair'
    | 'failure'
    | 'setAside'
    | 'stepBots'
    | 'receipts'
    | 'confirmationWait'
    | 'confirmationHistory'
  > &
    Partial<Pick<WorkflowRun, 'stageDeadlineAt'>>
  /** The titles of the person's own Bot conversations, by id. */
  botNames?: Readonly<Record<string, string | undefined>>
}) {
  const states = stageStates(stages, run)
  const receipts = run.repair?.mine === false ? undefined : run.receipts

  return (
    <ol aria-label={t('Steps')} className="space-y-0">
      {stages.map((stage, index) => {
        const state = states[index] ?? 'pending'
        const handed = run.stepBots?.find((row) => row.stageKey === stage.key)
        const name = handed?.sessionId ? botNames[handed.sessionId] : undefined
        const current = index === run.stageIndex && isOpenRun(run.status)
        const wait =
          current && run.confirmationWait?.stageKey === stage.key ? run.confirmationWait : undefined
        const history = run.confirmationHistory?.filter((row) => row.stageKey === stage.key) ?? []
        const confirmation = confirmationStageState(stage, state, history, wait)
        const attention = confirmation === 'expired' || confirmation === 'needs_review'
        const highlighted = current || FAILED.has(state) || state === 'may_finish'

        const label = (
          <>
            <span className={clsx('min-w-0 break-words', highlighted && 'font-medium')}>
              {stage.title}
            </span>
            <span
              className={clsx(
                'text-[12px]',
                attention ? 'text-status-attention' : stateTextClass(state),
              )}
            >
              {confirmation
                ? confirmationStageLabel(confirmation)
                : approvalAwareStageLabel(state, run.status === 'paused')}
            </span>
            {handed && (
              <span className="min-w-0 break-words text-[12px] text-tertiary">
                {name ? t('Handed to {name}', { name }) : t('Handed to another Bot')}
              </span>
            )}
          </>
        )

        return (
          <li
            key={stage.key}
            data-stage-state={state}
            aria-current={current ? 'step' : undefined}
            className="flex items-stretch gap-2.5"
          >
            <span className="flex w-4 shrink-0 flex-col items-center">
              <span className="flex size-4 shrink-0 items-center justify-center">
                {wait ? (
                  <Clock
                    className={clsx(
                      'size-4',
                      attention ? 'text-status-attention' : 'text-secondary',
                    )}
                    aria-hidden
                  />
                ) : (
                  <StageIcon state={state} running={run.status === 'running'} />
                )}
              </span>
              {index < stages.length - 1 && (
                <span className="my-0.5 w-px flex-1 bg-line-control" aria-hidden />
              )}
            </span>
            <div
              className={clsx(
                'flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 pb-3 text-[13px]',
                highlighted ? 'text-main' : 'text-secondary',
              )}
            >
              {state === 'done' && stage.kind === 'agent_step' && receipts ? (
                <StepResult receipt={receipts.find((row) => row.stageKey === stage.key)}>
                  {label}
                </StepResult>
              ) : (
                label
              )}
              {(wait !== undefined || history.length > 0) && (
                <ConfirmationDetails wait={wait} deadline={run.stageDeadlineAt} history={history} />
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

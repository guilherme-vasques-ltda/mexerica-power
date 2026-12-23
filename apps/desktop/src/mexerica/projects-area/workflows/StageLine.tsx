import clsx from 'clsx'
import { Check, Loader2, UserCheck, X } from 'lucide-react'

import { t } from '../../../i18n'

import { stageStateLabel } from './labels'
import { isOpenRun } from './model'
import { stageStates } from './stage-state'

import type { WorkflowRun, WorkflowStage } from './model'
import type { StageState } from './stage-state'

const DONE: readonly StageState[] = ['done', 'confirmed', 'repair_confirmed']
const FAILED: readonly StageState[] = [
  'failed',
  'repair_broken',
  'repair_failed',
  'repair_undo_blocked',
  'repair_undo_failed',
]
const WAITING: readonly StageState[] = ['waiting', 'repair_awaiting']
const WORKING: readonly StageState[] = ['may_finish', 'repair_executing', 'repair_undoing']
/** Going on, but nothing works on it right now: the run waits for the world. */
const STANDING: readonly StageState[] = ['current', 'repair_uncertain', 'repair_watching']

function StageIcon({ state, running }: { state: StageState; running: boolean }) {
  if (DONE.includes(state))
    return <Check className="size-4 text-status-success" strokeWidth={2} aria-hidden />
  if (FAILED.includes(state))
    return <X className="size-4 text-status-danger" strokeWidth={2} aria-hidden />
  if (WAITING.includes(state))
    return <UserCheck className="size-4 text-status-attention" strokeWidth={1.8} aria-hidden />
  if (state === 'finished')
    return <Check className="size-4 text-tertiary" strokeWidth={2} aria-hidden />
  if (WORKING.includes(state) || (state === 'current' && running))
    return (
      <Loader2
        className="size-4 animate-spin text-secondary motion-reduce:animate-none"
        strokeWidth={2}
        aria-hidden
      />
    )
  if (STANDING.includes(state))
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
  if (FAILED.includes(state)) return 'text-status-danger'
  if (WAITING.includes(state)) return 'text-status-attention'

  return 'text-tertiary'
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
    'status' | 'stageIndex' | 'cancelledStage' | 'repair' | 'failure' | 'setAside' | 'stepBots'
  >
  /** The titles of the person's own Bot conversations, by id. */
  botNames?: Readonly<Record<string, string | undefined>>
}) {
  const states = stageStates(stages, run)

  return (
    <ol aria-label={t('Steps')} className="space-y-0">
      {stages.map((stage, index) => {
        const state = states[index] ?? 'pending'
        const handed = run.stepBots?.find((row) => row.stageKey === stage.key)
        const name = handed?.sessionId ? botNames[handed.sessionId] : undefined
        const current = index === run.stageIndex && isOpenRun(run.status)
        const highlighted = current || FAILED.includes(state) || state === 'may_finish'

        return (
          <li
            key={stage.key}
            data-stage-state={state}
            aria-current={current ? 'step' : undefined}
            className="flex items-stretch gap-2.5"
          >
            <span className="flex w-4 shrink-0 flex-col items-center">
              <span className="flex size-4 shrink-0 items-center justify-center">
                <StageIcon state={state} running={run.status === 'running'} />
              </span>
              {index < stages.length - 1 && (
                <span className="my-0.5 w-px flex-1 bg-line-control" aria-hidden />
              )}
            </span>
            <span
              className={clsx(
                'flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 pb-3 text-[13px]',
                highlighted ? 'text-main' : 'text-secondary',
              )}
            >
              <span className={clsx(highlighted && 'font-medium')}>{stage.title}</span>
              <span className={clsx('text-[12px]', stateTextClass(state))}>
                {stageStateLabel(state, run.status === 'paused')}
              </span>
              {handed && (
                <span className="min-w-0 break-words text-[12px] text-tertiary">
                  {name ? t('Handed to {name}', { name }) : t('Handed to another Bot')}
                </span>
              )}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

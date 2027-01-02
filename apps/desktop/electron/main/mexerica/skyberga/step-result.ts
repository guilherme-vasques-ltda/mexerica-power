// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { finalAction, saving, sending } from '../../../../shared/mexerica/skyberga-result.ts'

import { sameGrant } from './safety-gate.ts'
import { saves } from './work-step.ts'

import type { Sight } from './window-view.ts'
import type { BarJob } from '../../../../../../packages/skyberga/src/bar.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { ResultLine, StepResult } from '../../../../shared/mexerica/skyberga-result.ts'
import type { WorkReport, StepReport } from './step-left.ts'
import type { gaveUpWith } from './step-retry.ts'
import type { Tabs } from './step-tab.ts'
import type { WorkStep } from './work-step.ts'

export type ResultRequest = {
  grant: SkybergaGrant
  turnId: string
  messageId: string
  work: string
}
export type RecordOfWork = {
  grant: SkybergaGrant
  turnId: string
  messageId?: string
  id: string
  receiptId: string
  steps: readonly WorkStep[]
  report: WorkReport
  abort: AbortController
}

/** One call of the Bot while its steps run. */
export type Job = RecordOfWork & {
  readonly byPerson?: import('./chrome-page-ask.ts').HumanPageAsk
  asked: number
  steps: WorkStep[]
  finished: Promise<void>
  lookupClosed: boolean
  refused?: Parameters<typeof gaveUpWith>[1]
  /** It stopped at a control that the window it was meant for, read whole, does not have. */
  absent?: boolean
  tabs?: Tabs
  /** The step that went out last, or is going out. */
  tried?: number
  /** It runs a request the person saved. */
  saved?: boolean
  /** What the Agent was shown when it asked for these steps. */
  before?: Sight
  /** How many steps were done when the person paused. */
  heldAt?: number
  /** It brought a page that nobody has seen to the front, and does nothing else. */
  unseen?: true
}

function actionOf(step: WorkStep): ResultLine['action'] {
  const item = step.mark?.what

  if (step.ends === 'delete') return 'delete'
  if (step.ends === 'send') {
    if (item === 'form') return 'submit'

    return item === 'message' ? 'message' : 'send'
  }
  if (saves(step)) return item === 'file' || item === 'note' ? item : 'save'
  if (step.direct?.action === 'keys') return 'key'
  if (step.direct?.action === 'window_scroll' || step.step?.action === 'scroll') return 'scroll'
  if (step.step?.action === 'type_text') return 'type'

  return step.direct ? 'open' : 'click'
}

function outcomeOf(action: ResultLine['action'], step: StepReport): ResultLine['outcome'] {
  if (step.sentItem && step.saved) return 'uncertain'
  if (step.status === 'cancelled')
    return step.reason === 'notice_unavailable' ? 'noNotice' : 'cancelled'
  if (step.status === 'failed') return step.reason === 'already_handled' ? 'uncertain' : 'skipped'
  if (step.status !== 'done') return 'uncertain'
  if (step.askedName) return 'skipped'
  if (step.sentItem === true && sending(action)) return 'sent'
  if (step.saved === true && saving(action)) return 'saved'
  if (step.answered === true && action === 'submit') return 'answered'

  return finalAction(action) ? 'uncertain' : 'changed'
}

export function summarize(
  steps: readonly WorkStep[],
  report: WorkReport,
): Pick<StepResult, 'status' | 'lines'> {
  const running = report.status === 'running'
  const last = report.steps.at(-1)
  const interrupted =
    report.status === 'uncertain' && last?.status !== 'uncertain' && last?.status !== 'failed'
  const lines: ResultLine[] = []

  if (
    report.total !== steps.length ||
    report.steps.length > steps.length ||
    (report.status === 'done' && report.steps.length !== steps.length) ||
    report.steps.some((item, index) => item.index !== index)
  )
    return { status: 'unknown', lines }

  for (const [index, step] of steps.entries()) {
    const over = report.steps.at(index)

    if (!over && running) break
    const action = actionOf(step)
    const unseen = interrupted && index === report.steps.length ? 'uncertain' : 'skipped'
    const outcome = over ? outcomeOf(action, over) : unseen

    lines.push({ action, outcome })
  }

  return { status: running ? 'running' : 'finished', lines }
}

/** What the bar says of the work: only what it sends, saves or deletes, and what is still to do. */
export function jobOf(
  steps: readonly WorkStep[],
  report: WorkReport,
  receiptId?: string,
): BarJob | null {
  const { status, lines } = summarize(steps, report)

  if (status === 'unknown') return null
  const { status: ending, reason } = report.steps.at(-1) ?? {}
  // A field cut while it was being typed may be half written: the bar says so.
  const half = report.steps.some(
    (item) =>
      item.status === 'uncertain' &&
      item.reason === 'cancelled' &&
      actionOf(steps[item.index]) === 'type',
  )

  return {
    over: status === 'finished',
    ...(receiptId && { receiptId }),
    ...(half && { half: true as const }),
    goals: steps.flatMap((step, index) => {
      const action = actionOf(step)
      const outcome = lines[index]?.outcome ?? 'waiting'

      return finalAction(action) && outcome !== 'changed' ? [{ action, outcome }] : []
    }),
    yours:
      status === 'finished' &&
      ending === 'failed' &&
      (reason === 'locked' || reason === 'protected_app' || reason === 'macos_asks'),
  }
}

export function resultRecord(job: RecordOfWork | null, request: ResultRequest) {
  if (!job) return
  if (
    job.id !== request.work ||
    job.report.work !== request.work ||
    job.messageId !== request.messageId ||
    job.turnId !== request.turnId ||
    !sameGrant(job.grant, request.grant) ||
    job.abort.signal.aborted ||
    job.report.status === 'stopped' ||
    job.report.status === 'paused'
  )
    return null

  return {
    signal: job.abort.signal,
    receiptId: job.receiptId,
    read: () => summarize(job.steps, job.report),
  }
}

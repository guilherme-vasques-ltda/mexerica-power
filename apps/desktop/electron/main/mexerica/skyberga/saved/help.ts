// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A saved request did not find a control, and the AI looks for it: that one step and no other. The
// turn it does this in can send, pay and delete nothing, now or ever after.
import { stepWords } from '../../../../../shared/mexerica/skyberga-saved/step-words.ts'
import { opens, returns } from '../work-step.ts'

import { engineSteps, savedStepOf } from './savable.ts'

import type {
  SavedRequest,
  SavedStep,
} from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import type { HelpTurn } from '../panel-chat.ts'
import type { Job } from '../step-result.ts'
import type { SkybergaStepWork } from '../step-work.ts'
import type { WorkStep } from '../work-step.ts'

/** What can only be found, with nothing to write in it. */
const FINDABLE = new Set<SavedStep['action']>(['click', 'double_click', 'right_click', 'menu'])
const NOTHING: readonly WorkStep[] = []

export type Helped = { how: 'done'; step: SavedStep | null } | { how: 'unsure' | 'missing' }
type Over = Pick<Job, 'turnId' | 'steps' | 'report'>
type Deps = {
  /** Puts the message in the conversation of Skyberga. Null when there is no AI to ask. */
  ask: (text: string) => HelpTurn | null
  /** What the person asked to buy before is no reason to pay now. */
  forgetPurchase: () => void
  steps: Pick<SkybergaStepWork, 'drop'>
}

/** Whether what is left sends nothing, also with a Return after a text. */
function sendsNothing(steps: readonly SavedStep[]) {
  const read = engineSteps(steps)

  return !!read && read.every((step) => !step.ends && !returns(step.direct))
}

export const mayHelp = ({ steps }: SavedRequest, at: number) =>
  FINDABLE.has(steps[at]!.action) && sendsNothing(steps.slice(at))

/** What the AI reads: the steps by their names, and never a text that was typed. */
function messageOf({ steps }: SavedRequest, at: number) {
  const line = (step: SavedStep, index: number) =>
    `${String(index + 1)}. ${stepWords(step, 'en', true)}`

  return [
    ...(at ? ['Already done:', ...steps.slice(0, at).map(line)] : []),
    'Not found, and the only step to do:',
    line(steps[at]!, at),
  ].join('\n')
}

/** The name of the control a step is about. */
export const controlOf = (step: SavedStep) =>
  'label' in step ? (step.label ?? '') : step.action === 'menu' ? step.menu : ''

/** The same step under its new name, when the AI took exactly one and it surely worked. */
function renamed(was: SavedStep, done: readonly WorkStep[]): SavedStep | null {
  const now = done.length === 1 ? savedStepOf(done[0]!) : null

  return now &&
    typeof now !== 'string' &&
    now.action === was.action &&
    controlOf(now) !== controlOf(was)
    ? now
    : null
}

export function createSavedHelp({ ask, forgetPurchase, steps }: Deps) {
  /** Turns that helped once. A step of theirs may come late, or in another session. */
  const locked = new Set<string>()
  let open: { turn: HelpTurn; turns: Set<string>; jobs: Over[] } | null = null

  function stop() {
    if (!open) return
    for (const turnId of open.turns) steps.drop({ turnId })
    open.turn.stop()
  }

  return {
    /** All that a turn may send: nothing when it is helping. Undefined when it is another one. */
    plannedFor(this: void, turnId: string, messageId?: string) {
      const helping = open && (messageId === undefined || messageId === open.turn.messageId)

      if (helping) {
        locked.add(turnId)
        open!.turns.add(turnId)
      }

      return locked.has(turnId) ? NOTHING : undefined
    },
    over(job: Over) {
      if (open?.turns.has(job.turnId)) open.jobs.push(job)
    },
    async find(
      this: void,
      request: SavedRequest,
      at: number,
      signal: AbortSignal,
    ): Promise<Helped> {
      if (open || signal.aborted) return { how: 'missing' }
      forgetPurchase()
      const turn = ask(messageOf(request, at))

      if (!turn) return { how: 'missing' }
      const mine = { turn, turns: new Set<string>(), jobs: [] as Over[] }

      open = mine
      signal.addEventListener('abort', stop, { once: true })
      const ended = await turn.ended

      signal.removeEventListener('abort', stop)
      open = null
      const taken = mine.jobs.flatMap(({ steps: all, report }) =>
        report.steps
          .filter(({ status }) => status !== 'failed')
          .map(({ index, status }) => ({ step: all[index]!, status })),
      )
      const acted = taken.filter(({ step }) => !opens(step))
      const sure = acted.every(({ status }) => status === 'done')
      const last = mine.jobs.at(-1)?.report.status

      if (!acted.length) return { how: 'missing' }
      if (!sure || ended !== 'done' || last !== 'done') return { how: 'unsure' }

      return {
        how: 'done',
        step: renamed(
          request.steps[at]!,
          acted.map(({ step }) => step),
        ),
      }
    },
  }
}

export type SkybergaSavedHelp = ReturnType<typeof createSavedHelp>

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
type Screen = Job['report']['screen'] | undefined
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
  FINDABLE.has(steps[at]!.action) &&
  // A page where a password was typed is not shown to the AI, nor one where it is still to come.
  !steps.some(({ action }) => action === 'yours') &&
  sendsNothing(steps.slice(at))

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

const scrolls = ({ step, direct }: WorkStep) =>
  step?.action === 'scroll' || direct?.action === 'window_scroll'

/**
 * The same step under its new name. The AI may press a control by a part of its name, so the name
 * is offered only when a screen had it whole. A menu is only ever opened by its whole name.
 */
function renamed(was: SavedStep, done: WorkStep, seen: readonly Screen[]): SavedStep | null {
  const now = savedStepOf(done)

  if (typeof now === 'string' || now.action !== was.action || controlOf(now) === controlOf(was))
    return null
  const whole =
    now.action === 'menu' ||
    seen.some((screen) =>
      screen?.controls.some(
        ({ role, label }) => 'role' in now && role === now.role && label === controlOf(now),
      ),
    )

  return whole ? now : null
}

export function createSavedHelp({ ask, forgetPurchase, steps }: Deps) {
  /** Turns that helped once. A step of theirs may come late, or in another session. */
  const locked = new Set<string>()
  /** The messages that asked for help, over or not. */
  const helped = new Set<string>()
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
      } else if (messageId !== undefined && helped.has(messageId)) {
        // It waited in a queue, or came after a stop: nothing of it is wanted any more.
        locked.add(turnId)
        steps.drop({ turnId })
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
      /** What was on the screen where the step was not found. */
      screen?: Screen,
    ): Promise<Helped> {
      if (open || signal.aborted) return { how: 'missing' }
      forgetPurchase()
      const turn = ask(messageOf(request, at))

      if (!turn) return { how: 'missing' }
      const mine = { turn, turns: new Set<string>(), jobs: [] as Over[] }

      open = mine
      helped.add(turn.messageId)
      signal.addEventListener('abort', stop, { once: true })
      const ended = await turn.ended

      signal.removeEventListener('abort', stop)
      open = null
      const taken = mine.jobs.flatMap(({ steps: all, report }) =>
        report.steps
          .filter(({ status }) => status !== 'failed')
          .map(({ index, status }) => ({ step: all[index]!, status })),
      )
      const acted = taken.filter(({ step }) => !opens(step) && !scrolls(step))
      const [only] = acted
      const last = mine.jobs.at(-1)?.report.status

      if (!only) return { how: 'missing' }
      if (acted.length > 1 || only.status !== 'done' || ended !== 'done' || last !== 'done')
        return { how: 'unsure' }
      const seen = [screen, ...mine.jobs.slice(0, -1).map(({ report }) => report.screen)]

      return { how: 'done', step: renamed(request.steps[at]!, only.step, seen) }
    },
  }
}

export type SkybergaSavedHelp = ReturnType<typeof createSavedHelp>

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What the runner of saved requests reads from a list of steps and from how it ended.
import { asksToApprove } from '../../../../../shared/mexerica/skyberga-saved/approves.ts'
import { bareName, counts } from '../approve-step.ts'

import { forEngine } from './savable.ts'

import type { SavedStep, StopReason } from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import type { StepReport, WorkReport } from '../step-left.ts'
import type { SkybergaStepWork } from '../step-work.ts'
import type { WorkStep } from '../work-step.ts'

export type RunnerSteps = Pick<
  SkybergaStepWork,
  'start' | 'lastAsked' | 'wait' | 'subscribe' | 'drop' | 'leave' | 'triedLast'
>

const REASONS: Partial<Record<NonNullable<StepReport['reason']>, StopReason>> = {
  not_found: 'missing',
  recipient_unknown: 'missing',
  app_unsure: 'missing',
  target_changed: 'missing',
  screen_unavailable: 'missing',
  locked: 'yours',
  effect_unknown: 'yours',
  protected_app: 'yours',
  macos_asks: 'yours',
  show_mode: 'mode',
  act_only: 'mode',
  actions_disabled: 'mode',
  apps_off: 'mode',
  person_busy: 'person',
  unconfirmed: 'unsure',
  already_handled: 'unsure',
}

const ENDINGS: Partial<Record<WorkReport['status'], StopReason>> = {
  uncertain: 'unsure',
  cancelled: 'refused',
}

/** What only leads somewhere. In a file the number is part of its name, and "Approve (3)" says how many, which its question shows. */
const COUNTED = /^AX(?:Link|RadioButton|Tab|StaticText)$/u

/** "Inbox (3)" as the only "Inbox" with another count on this screen, by its whole name. */
export function recounted(
  step: SavedStep,
  screen: WorkReport['screen'] | undefined,
): SavedStep | null {
  if (
    step.action !== 'click' ||
    !counts(step.label) ||
    !(COUNTED.test(step.role) || asksToApprove(step))
  )
    return null
  const name = bareName(step.label)
  const same = screen?.controls.filter(
    ({ role, label }) => role === step.role && bareName(label) === name,
  )

  return name && same?.length === 1 && !screen?.more ? { ...step, label: same[0]!.label } : null
}

/** The steps in the lists the engine takes, and the volume between them. */
export function listsOf(steps: readonly SavedStep[], from: number) {
  const lists: { first: number; steps: SavedStep[] }[] = []

  for (const [at, step] of steps.entries()) {
    if (at < from) continue
    const last = lists.at(-1)

    if (last && forEngine(step) && last.steps.every(forEngine)) last.steps.push(step)
    else lists.push({ first: at, steps: [step] })
  }

  return lists
}

/** A page on its way gets this long to take the place of the one before it. */
const ARRIVE_MS = 1500

/** The page came up with the cursor already in its password field: there the person goes on. */
export function arrivalOf(steps: readonly WorkStep[], ready: () => boolean) {
  let arrive = () => {}
  const arrived = new Promise<'arrived'>((done) => {
    arrive = () => done('arrived')
  })

  return {
    arrived,
    told({ status, steps: over }: WorkReport) {
      const last = over.length >= steps.length - 1 && !steps.at(-1)?.ends

      if (last && status === 'paused' && ready()) setTimeout(() => ready() && arrive(), ARRIVE_MS)
    },
  }
}

/** Where the engine stopped in the saved request, and why. */
export function stoppedAt({ status, steps, screen }: WorkReport, first: number) {
  const last = steps.at(-1)
  const reason: StopReason = ENDINGS[status] ?? (last?.reason && REASONS[last.reason]) ?? 'failed'

  return {
    how: 'stopped' as const,
    at: first + (last?.index ?? 0),
    reason,
    screen,
    absent: last?.reason === 'not_found',
  }
}

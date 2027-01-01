// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Does a saved request again: its steps go through the same engine and the same locks as what a Bot
// asks for, with no Bot in between. Only the volume, which no window has, is changed here.
import { randomUUID } from 'node:crypto'

import { asksToApprove } from '../../../../../shared/mexerica/skyberga-saved/approves.ts'
import { bareName, counts } from '../approve-step.ts'

import { mayHelp } from './help.ts'
import { engineSteps, forEngine } from './savable.ts'

import type {
  SavedRequest,
  SavedStep,
  StopReason,
} from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import type { SkybergaGrant } from '../../../../../../../packages/skyberga/src/v1.3.ts'
import type { StepReport, WorkReport } from '../step-left.ts'
import type { Job } from '../step-result.ts'
import type { SkybergaStepWork } from '../step-work.ts'
import type { WorkStep } from '../work-step.ts'
import type { VolumeAction } from '../volume.ts'
import type { SkybergaSavedHelp } from './help.ts'

const WAIT_MS = 60_000

const REASONS: Partial<Record<NonNullable<StepReport['reason']>, StopReason>> = {
  not_found: 'missing',
  recipient_unknown: 'missing',
  app_unsure: 'missing',
  target_changed: 'missing',
  screen_unavailable: 'missing',
  locked: 'yours',
  protected_app: 'yours',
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

export type Progress = {
  request: SavedRequest
  at: number
  state: 'running' | 'done' | 'stopped'
  /** The AI is looking for this step, or found one of them. */
  help?: true
}
/** A control that was found under another name. */
export type Renamed = { at: number; step: SavedStep }
type Ended =
  | { how: 'done'; helped?: true; renamed?: Renamed }
  | { how: 'cut' }
  | {
      how: 'stopped'
      at: number
      reason: StopReason
      screen?: WorkReport['screen']
      absent?: boolean
    }
type Run = { turnId: string; abort: AbortController }
type Deps = {
  steps: Pick<SkybergaStepWork, 'start' | 'lastAsked' | 'wait' | 'subscribe' | 'drop'>
  grant: () => SkybergaGrant | null
  /** Waits out a pause. Null when the session ended. */
  checkpoint: (grant: SkybergaGrant, signal: AbortSignal) => Promise<unknown>
  volume: (change: VolumeAction) => Promise<boolean>
  changed: () => void
  /** Asks the AI for a step that was not found. Null when it cannot be asked. */
  help?: () => SkybergaSavedHelp['find'] | null
  /** How long the end of a request stays on the bar. */
  shownMs?: number
}

/** What only leads somewhere. In a file the number is part of its name, and "Approve (3)" says how many, which its question shows. */
const COUNTED = /^AX(?:Link|RadioButton|Tab|StaticText)$/u

/** "Inbox (3)" as the only "Inbox" with another count on this screen, by its whole name. */
function recounted(step: SavedStep, screen: WorkReport['screen'] | undefined): SavedStep | null {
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
function listsOf(steps: readonly SavedStep[], from: number) {
  const lists: { first: number; steps: SavedStep[] }[] = []

  for (const [at, step] of steps.entries()) {
    if (at < from) continue
    const last = lists.at(-1)

    if (last && forEngine(step) && last.steps.every(forEngine)) last.steps.push(step)
    else lists.push({ first: at, steps: [step] })
  }

  return lists
}

export function createSavedRunner(deps: Deps) {
  let progress: Progress | null = null
  let current: Run | null = null
  let fade: ReturnType<typeof setTimeout> | undefined
  /** The lists that stopped at a control their own window, read whole, does not have. */
  const absent = new Set<string>()

  function show(next: Progress | null) {
    clearTimeout(fade)
    progress = next
    if (next && next.state !== 'running') {
      fade = setTimeout(() => show(null), deps.shownMs ?? 8000)
      fade.unref?.()
    }
    deps.changed()
  }

  async function engine(
    request: SavedRequest,
    list: { first: number; steps: SavedStep[] },
    planned: readonly WorkStep[],
    turnId: string,
    signal: AbortSignal,
  ): Promise<Ended> {
    const grant = deps.grant()
    const work = engineSteps(list.steps)
    const id = randomUUID()

    if (!grant || signal.aborted) return { how: 'cut' }
    if (!work) return { how: 'stopped', at: list.first, reason: 'failed' }
    const tell = (report: WorkReport) => {
      if (report.work !== id || report.status !== 'running') return
      const at = list.first + Math.min(report.steps.length, list.steps.length - 1)

      if (current?.turnId === turnId && progress?.at !== at) show({ request, at, state: 'running' })
    }
    const off = deps.steps.subscribe(tell)

    try {
      const asked = deps.steps.lastAsked()

      if (!deps.steps.start(grant, turnId, id, work, asked, undefined, planned))
        return { how: 'stopped', at: list.first, reason: 'failed' }
      for (;;) {
        const report = await deps.steps.wait(id, WAIT_MS)

        // Another request took its place.
        if (!report) return { how: 'cut' }
        if (report.status === 'running' || report.status === 'paused') continue
        if (report.status === 'done') return { how: 'done' }
        if (report.status === 'stopped') return { how: 'cut' }
        const last = report.steps.at(-1)
        const reason = ENDINGS[report.status] ?? (last?.reason && REASONS[last.reason])

        return {
          how: 'stopped',
          at: list.first + (last?.index ?? 0),
          reason: reason ?? 'failed',
          screen: report.screen,
          absent: last?.reason === 'not_found' || absent.delete(id),
        }
      }
    } finally {
      off()
    }
  }

  /** The one step that was not found goes to the AI, once in a run, and the rest is done here. */
  async function helped(
    request: SavedRequest,
    at: number,
    turnId: string,
    signal: AbortSignal,
    screen: WorkReport['screen'] | undefined,
  ): Promise<Ended | null> {
    const find = mayHelp(request, at) ? deps.help?.() : null

    if (!find) return null
    show({ request, at, state: 'running', help: true })
    const found = await find(request, at, signal, screen)

    if (signal.aborted) return { how: 'cut' }
    if (found.how !== 'done') return { how: 'stopped', at, reason: found.how }
    const ended = await steps(request, at + 1, turnId, signal, false)

    if (ended.how !== 'done') return ended

    return { ...ended, helped: true, ...(found.step && { renamed: { at, step: found.step } }) }
  }

  async function steps(
    request: SavedRequest,
    from: number,
    turnId: string,
    signal: AbortSignal,
    mayAsk = true,
  ): Promise<Ended> {
    const planned = engineSteps(request.steps.slice(from)) ?? []

    for (const list of listsOf(request.steps, from)) {
      show({ request, at: list.first, state: 'running' })
      const [step] = list.steps

      if (step?.action !== 'volume') {
        let ended = await engine(request, list, planned, turnId, signal)

        // Once for each step, and only when what was saved is nowhere on the screen.
        for (let tried = -1; ended.how === 'stopped' && ended.reason === 'missing';) {
          const at: number = ended.at - list.first
          const again = ended.at === tried ? null : recounted(list.steps[at]!, ended.screen)

          if (!again) break
          tried = ended.at
          list.steps = [again, ...list.steps.slice(at + 1)]
          list.first = ended.at
          ended = await engine(request, list, planned, turnId, signal)
        }
        if (ended.how === 'stopped' && ended.absent && mayAsk)
          return (await helped(request, ended.at, turnId, signal, ended.screen)) ?? ended
        if (ended.how !== 'done') return ended
        continue
      }
      const grant = deps.grant()

      if (!grant || !(await deps.checkpoint(grant, signal))) return { how: 'cut' }
      if (!(await deps.volume(step.change)))
        return { how: 'stopped', at: list.first, reason: 'failed' }
    }

    return { how: 'done' }
  }

  return {
    progress: () => progress,
    running: () => current !== null,
    over({ id, turnId, absent: gone }: Pick<Job, 'id' | 'turnId' | 'absent'>) {
      if (gone && turnId === current?.turnId) absent.add(id)
    },
    async run(request: SavedRequest, from = 0): Promise<Ended> {
      const mine: Run = { turnId: `saved-${randomUUID()}`, abort: new AbortController() }

      current = mine
      const ended = await steps(request, from, mine.turnId, mine.abort.signal).catch((): Ended => ({
        how: 'stopped',
        at: progress?.at ?? from,
        reason: 'failed',
      }))

      if (current !== mine) return { how: 'cut' }
      current = null
      if (ended.how === 'cut') show(null)
      else
        show({
          request,
          at: ended.how === 'done' ? request.steps.length - 1 : ended.at,
          state: ended.how,
          ...(ended.how === 'done' && ended.helped && { help: true }),
        })

      return ended
    },
    /** The person said cancel: what is left is not done. True when something was running. */
    cut() {
      if (!current) return false
      const { turnId, abort } = current

      abort.abort()
      deps.steps.drop({ turnId })

      return true
    },
    dispose() {
      clearTimeout(fade)
      current?.abort.abort()
    },
  }
}

export type SkybergaSavedRunner = ReturnType<typeof createSavedRunner>

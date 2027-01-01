// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Does a saved request again: its steps go through the same engine and the same locks as what a Bot
// asks for, with no Bot in between. Only the volume, which no window has, is changed here.
import { randomUUID } from 'node:crypto'

import { asksToApprove } from '../../../../../shared/mexerica/skyberga-saved/approves.ts'

import { mayHelp } from './help.ts'
import { arrivalOf, listsOf, recounted, stoppedAt } from './runner-parts.ts'
import { engineSteps } from './savable.ts'

import type {
  SavedRequest,
  SavedStep,
  StopReason,
} from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import type { SkybergaGrant } from '../../../../../../../packages/skyberga/src/v1.3.ts'
import type { WorkReport } from '../step-left.ts'
import type { Job } from '../step-result.ts'
import type { SkybergaStepWork } from '../step-work.ts'
import type { Landing, WorkStep } from '../work-step.ts'
import type { VolumeAction } from '../volume.ts'
import type { SkybergaSavedHelp } from './help.ts'
import type { SkybergaYours } from './yours.ts'

const WAIT_MS = 60_000

export type Progress = {
  request: SavedRequest
  at: number
  state: 'running' | 'done' | 'stopped'
  /** The AI is looking for this step, or found one of them. */
  help?: true
  /** The person types a password. `leave`: the cursor has to leave the field first. */
  yours?: 'type' | 'leave'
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
type List = { first: number; steps: SavedStep[] }
type Deps = {
  steps: Pick<SkybergaStepWork, 'start' | 'lastAsked' | 'wait' | 'subscribe' | 'drop'>
  grant: () => SkybergaGrant | null
  /** Waits out a pause. Null when the session ended. */
  checkpoint: (grant: SkybergaGrant, signal: AbortSignal) => Promise<unknown>
  volume: (change: VolumeAction) => Promise<boolean>
  changed: () => void
  /** Asks the AI for a step that was not found. Null when it cannot be asked. */
  help?: () => SkybergaSavedHelp['find'] | null
  /** Waits for the person to type a password. */
  yours?: Pick<SkybergaYours, 'pass' | 'back' | 'left' | 'locked'>
  /** How long the end of a request stays on the bar. */
  shownMs?: number
}

export function createSavedRunner(deps: Deps) {
  let progress: Progress | null = null
  let current: { turnId: string; abort: AbortController } | null = null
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
    list: List,
    planned: readonly WorkStep[],
    turnId: string,
    signal: AbortSignal,
    lands?: Landing,
  ): Promise<Ended> {
    const grant = deps.grant()
    const work = engineSteps(list.steps)?.map((step) => (lands ? { ...step, lands } : step))
    const id = randomUUID()

    if (!grant || signal.aborted) return { how: 'cut' }
    if (!work) return { how: 'stopped', at: list.first, reason: 'failed' }
    const waits = request.steps[list.first + list.steps.length]?.action === 'yours'
    const arrival = arrivalOf(work, () => waits && deps.yours?.locked() === true)
    const tell = (report: WorkReport) => {
      if (report.work === id) arrival.told(report)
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
        const report = await Promise.race([deps.steps.wait(id, WAIT_MS), arrival.arrived])

        if (report === 'arrived') {
          deps.steps.drop({ at: asked })

          return { how: 'done' }
        }

        // Another request took its place.
        if (!report) return { how: 'cut' }
        if (report.status === 'running' || report.status === 'paused') continue
        if (report.status === 'done') return { how: 'done' }
        if (report.status === 'stopped') return { how: 'cut' }
        const ended = stoppedAt(report, list.first)

        return { ...ended, absent: ended.absent || absent.delete(id) }
      }
    } finally {
      off()
    }
  }

  /** The same list, where a name on the screen now may have another count. */
  async function counted(
    request: SavedRequest,
    list: List,
    ...rest: [readonly WorkStep[], string, AbortSignal, Landing?]
  ): Promise<Ended> {
    let ended = await engine(request, list, ...rest)

    // Once for each step, and only when what was saved is nowhere on the screen.
    for (let tried = -1; ended.how === 'stopped' && ended.reason === 'missing';) {
      const at: number = ended.at - list.first
      const again = ended.at === tried ? null : recounted(list.steps[at]!, ended.screen)

      if (!again) break
      tried = ended.at
      list.steps = [again, ...list.steps.slice(at + 1)]
      list.first = ended.at
      ended = await engine(request, list, ...rest)
    }

    return ended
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

  /** The password is the person's. Then the button after it, once, and only where they typed it. */
  async function person(
    request: SavedRequest,
    at: number,
    turnId: string,
    signal: AbortSignal,
  ): Promise<Ended> {
    const { yours } = deps
    const next = request.steps[at + 1]
    const ask = (how: 'type' | 'leave') => show({ request, at, state: 'running', yours: how })

    ask('type')
    const passed = await yours?.pass(next, turnId, signal, () => ask('leave'))

    if (!passed) return yours ? { how: 'cut' } : { how: 'stopped', at, reason: 'yours' }
    if (passed.how === 'elsewhere') return { how: 'stopped', at, reason: 'yours' }
    if (passed.how === 'gone') {
      // A question is never skipped, only a button that did what the person did by themselves.
      const skip = passed.entered && !!next && !asksToApprove(next)

      return steps(request, at + (skip ? 2 : 1), turnId, signal)
    }
    if (next?.action !== 'click' && next?.action !== 'send')
      return steps(request, at + 1, turnId, signal)
    const planned = engineSteps(request.steps.slice(at + 1)) ?? []
    const list = { first: at + 1, steps: [next] }

    show({ request, at: at + 1, state: 'running' })
    const lands = next.action === 'click' ? passed.landing : undefined
    const ended = await counted(request, list, planned, turnId, signal, lands).finally(() =>
      passed.how === 'behind' ? yours!.back() : undefined,
    )

    if (ended.how !== 'done') return ended
    // Still there: what was typed is wrong or incomplete, and trying again could lock the account.
    if (request.steps[at + 2]?.action !== 'yours' && !(await yours!.left(passed.landing, signal)))
      return signal.aborted ? { how: 'cut' } : { how: 'stopped', at, reason: 'yours' }

    return steps(request, at + 2, turnId, signal)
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

      if (step?.action === 'yours') return person(request, list.first, turnId, signal)
      if (step?.action !== 'volume') {
        const ended = await counted(request, list, planned, turnId, signal)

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
      const mine = { turnId: `saved-${randomUUID()}`, abort: new AbortController() }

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

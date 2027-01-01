// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Does a saved request again: its steps go through the same engine and the same locks as what a Bot
// asks for, with no Bot in between. Only the volume, which no window has, is changed here.
import { randomUUID } from 'node:crypto'

import { engineSteps, forEngine } from './savable.ts'

import type {
  SavedRequest,
  SavedStep,
  StopReason,
} from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import type { SkybergaGrant } from '../../../../../../../packages/skyberga/src/v1.3.ts'
import type { StepReport, WorkReport } from '../step-left.ts'
import type { SkybergaStepWork } from '../step-work.ts'
import type { WorkStep } from '../work-step.ts'
import type { VolumeAction } from '../volume.ts'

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
}
type Ended = { how: 'done' } | { how: 'cut' } | { how: 'stopped'; at: number; reason: StopReason }
type Run = { turnId: string; abort: AbortController }
type Deps = {
  steps: Pick<SkybergaStepWork, 'start' | 'lastAsked' | 'wait' | 'subscribe' | 'drop'>
  grant: () => SkybergaGrant | null
  /** Waits out a pause. Null when the session ended. */
  checkpoint: (grant: SkybergaGrant, signal: AbortSignal) => Promise<unknown>
  volume: (change: VolumeAction) => Promise<boolean>
  changed: () => void
  /** How long the end of a request stays on the bar. */
  shownMs?: number
}

const COUNT = /[([（［]\p{Nd}{1,6}\+?[)\]）］]$/u
/** What a count is written on. Not a file, whose number is part of its name. */
const COUNTED = /^AX(?:Button|Link|RadioButton|Tab|MenuButton|StaticText)$/u

/** "Inbox (3)" as "Inbox": tomorrow it is another number. Null when there is none. */
function withoutCount(step: SavedStep): SavedStep | null {
  if (step.action !== 'click' || !COUNTED.test(step.role)) return null
  const label = step.label.trimEnd().replace(COUNT, '').trimEnd()

  return label && label !== step.label ? { ...step, label } : null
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

        return { how: 'stopped', at: list.first + (last?.index ?? 0), reason: reason ?? 'failed' }
      }
    } finally {
      off()
    }
  }

  async function steps(request: SavedRequest, from: number, turnId: string, signal: AbortSignal) {
    const planned = engineSteps(request.steps.slice(from)) ?? []

    for (const list of listsOf(request.steps, from)) {
      show({ request, at: list.first, state: 'running' })
      const [step] = list.steps

      if (step?.action !== 'volume') {
        let ended = await engine(request, list, planned, turnId, signal)

        // Only once what was saved is nowhere on the screen.
        while (ended.how === 'stopped' && ended.reason === 'missing') {
          const at = ended.at - list.first
          const bare = withoutCount(list.steps[at]!)

          if (!bare) break
          list.steps = [bare, ...list.steps.slice(at + 1)]
          list.first = ended.at
          ended = await engine(request, list, planned, turnId, signal)
        }
        if (ended.how !== 'done') return ended
        continue
      }
      const grant = deps.grant()

      if (!grant || !(await deps.checkpoint(grant, signal))) return { how: 'cut' } as const
      if (!(await deps.volume(step.change)))
        return { how: 'stopped', at: list.first, reason: 'failed' } as const
    }

    return { how: 'done' } as const
  }

  return {
    progress: () => progress,
    running: () => current !== null,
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

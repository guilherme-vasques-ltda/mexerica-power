// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Runs a saved request with no AI, through the step engine. Pause holds it and Stop ends it.
import { randomUUID } from 'node:crypto'

import { stepText } from '../../../../../shared/mexerica/skyberga-saved/step-words.ts'
import { LIVE_STEP_COPY } from '../../../skyberga/live/live-step-copy.ts'
import { readWorkSteps } from '../work-step.ts'

import { SAVED_TURN } from './recorder.ts'
import { unsavable } from './savable.ts'

import type { BarUpdate } from '../../../../../../../packages/skyberga/src/bar.ts'
import type { SkybergaGrant } from '../../../../../../../packages/skyberga/src/v1.3.ts'
import type {
  SavedProblem,
  SavedRequest,
} from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import type { SkybergaStepWork } from '../step-work.ts'
import type { VolumeAction } from '../volume.ts'
import type { SkybergaWork } from '../work.ts'

export type RunnerDeps = {
  engine: () => SkybergaStepWork | undefined
  grant: () => SkybergaGrant | null | undefined
  /** A request to the Bot is in course. */
  busy: () => boolean
  work: Pick<SkybergaWork, 'signal' | 'checkpoint'>
  volume: (change: VolumeAction) => Promise<boolean>
  locale: () => string
  progress: (saved: BarUpdate['saved'] | null) => void
  failed: (request: SavedRequest, at: number, note: string) => void
}

/** How often the bar hears which step it is on. */
const PROGRESS_MS = 200

export function createRunner(deps: RunnerDeps) {
  let running: { id: string; turnId: string; abort: AbortController } | null = null

  const words = () => {
    const copy: Partial<typeof LIVE_STEP_COPY> = LIVE_STEP_COPY

    return (copy[deps.locale() as keyof typeof LIVE_STEP_COPY] ?? LIVE_STEP_COPY.en).failed
  }

  function cut() {
    const current = running

    if (!current) return
    running = null
    current.abort.abort()
    deps.engine()?.drop({ turnId: current.turnId })
    deps.progress(null)
  }

  /** Null when it was cut or stopped, and the step it failed at when it did not get to the end. */
  async function perform(
    request: SavedRequest,
    from: number,
    engine: SkybergaStepWork,
    start: SkybergaGrant,
    turnId: string,
    signal: AbortSignal,
  ): Promise<'done' | { at: number; note: string } | null> {
    // One moment for the whole run: a stop or a newer request from the server ends it.
    const asked = engine.moment()
    const total = request.steps.length
    const show = (at: number) => {
      const step = request.steps[Math.min(at, total - 1)]

      if (signal.aborted) return
      deps.progress({ name: request.name, at, total, line: stepText(step, deps.locale()) })
    }
    let grant = start
    let last: string | undefined

    for (let at = from; at < total;) {
      const go = await deps.work.checkpoint(grant, signal)

      if (!go || go.grant.mode === 'show' || (last && engine.current()?.work !== last)) return null
      grant = go.grant
      show(at)
      const step = request.steps[at]

      if (step.action === 'volume') {
        if (!(await deps.volume(step.change))) return { at, note: words().failed }
        at++
        continue
      }
      const next = request.steps.findIndex((one, index) => index > at && one.action === 'volume')
      const end = next < 0 ? total : next
      const id = `${turnId}:${String(at)}`
      const stretch = readWorkSteps(request.steps.slice(at, end))!
      let report = engine.start(grant, turnId, id, stretch, asked)

      last = id
      while (report && (report.status === 'running' || report.status === 'paused')) {
        show(at + report.steps.length)
        report = await engine.wait(id, PROGRESS_MS)
      }
      if (!report || signal.aborted) return null
      if (report.status === 'stopped' || report.status === 'cancelled') return null
      if (report.status !== 'done') {
        const over = report.steps.at(-1)
        const reason = over?.reason ?? (report.status === 'uncertain' ? 'unconfirmed' : 'failed')
        const notes: Partial<Record<string, string>> = words()

        return { at: at + (over?.index ?? 0), note: notes[reason] ?? words().failed }
      }
      at = end
    }

    return 'done'
  }

  return {
    cut,
    /** Null when it started, or is already running. */
    run(request: SavedRequest, from = 0): SavedProblem | null {
      if (running?.id === request.id) return null
      const why = unsavable(request.steps)

      if (why) return why
      const engine = deps.engine()
      const grant = deps.grant()
      const ended = grant && deps.work.signal(grant.sessionId)

      if (!engine || !grant || !ended) return 'no_session'
      if (grant.mode === 'show') return 'not_act'
      cut()
      const theirs = engine.current()?.status

      if (deps.busy() || theirs === 'running' || theirs === 'paused') return 'busy'
      const current = {
        id: request.id,
        turnId: SAVED_TURN + randomUUID(),
        abort: new AbortController(),
      }
      const signal = AbortSignal.any([ended, current.abort.signal])

      running = current
      void perform(request, from, engine, grant, current.turnId, signal)
        .catch(() => ({ at: from, note: words().failed }))
        .then((end) => {
          if (running !== current) return
          running = null
          if (!end) return deps.progress(null)
          const total = request.steps.length
          const at = end === 'done' ? total : end.at
          const line = stepText(request.steps[Math.min(at, total - 1)], deps.locale())
          const ending = end === 'done' ? 'done' : 'failed'

          deps.progress({ name: request.name, at, total, line, ending })
          if (end !== 'done') deps.failed(request, end.at, end.note)
        })

      return null
    },
  }
}

import type { ChromePageClick } from './chrome-page-ask.ts'
import type { InputGuard } from './input-guard.ts'
import type { Observation } from './observation.ts'

export function traceActionDispatch(via: 'chrome-extension' | 'desktop') {
  if (
    process.env.NUPHOS_E2E === '1' &&
    process.env.MEXERICA_SMOKE_HOME &&
    process.env.MEXERICA_SKYBERGA_TIMING === '1'
  )
    console.log(`[skyberga-proof] dispatch=${via}`)
}

type Ready = () => boolean
export type MarkPageClick = (observation: Observation, signal: AbortSignal) => Promise<Ready | null>
type Plan = {
  allowed: Ready
  check: (signal: AbortSignal) => Promise<boolean>
  mark: (signal: AbortSignal) => Promise<Ready | null>
  beforeWrite: (still: Ready) => Promise<boolean>
}

export function dispatchObservedPageClick(
  dispatch: ReturnType<typeof chromePageDispatch>,
  observation: Observation,
  guard: Pick<InputGuard, 'isAvailable' | 'pageWriteCheck'>,
  plan: { mark?: MarkPageClick; beforeWrite: Plan['beforeWrite']; allowed: Ready },
  signal: AbortSignal,
) {
  const { mark, beforeWrite, allowed } = plan

  if (observation.draft || !mark || !observation.pageClick)
    return Promise.resolve('not_dispatched' as const)

  return dispatch.run(
    observation.pageClick,
    {
      allowed: () => guard.isAvailable() && allowed(),
      check: (within) => guard.pageWriteCheck(observation.intent.grant, within),
      mark: (within) => mark(observation, within),
      beforeWrite,
    },
    signal,
  )
}

export function chromePageDispatch() {
  let active: { click: ChromePageClick; cancel: AbortController; stopping: boolean } | undefined

  return {
    busy: () => Boolean(active),
    async interrupt() {
      const job = active

      if (!job) return true
      job.stopping = true
      job.cancel.abort()
      const quiet = await job.click.stop().catch(() => false)

      if (quiet && active === job) active = undefined

      return quiet
    },
    async run(click: ChromePageClick, plan: Plan, signal: AbortSignal) {
      if (active || signal.aborted || !plan.allowed()) return 'not_dispatched' as const
      const job = { click, cancel: new AbortController(), stopping: false }
      const within = AbortSignal.any([signal, job.cancel.signal])
      const current = () => active === job && !within.aborted && plan.allowed()
      let dispatched = false
      let finished = false

      active = job
      try {
        if (!(await plan.check(within)) || !current()) return 'not_dispatched' as const
        const marked = await plan.mark(within)
        const ready = () => current() && marked?.() === true

        if (
          !ready() ||
          !(await plan.check(within)) ||
          !ready() ||
          !(await plan.beforeWrite(ready)) ||
          !ready()
        )
          return 'not_dispatched' as const
        dispatched = true
        traceActionDispatch('chrome-extension')
        const answer = await click.send(within)

        finished = answer.finished

        return answer.result
      } catch {
        return dispatched ? ('unknown' as const) : ('not_dispatched' as const)
      } finally {
        if (active === job && !job.stopping && (!dispatched || finished)) active = undefined
      }
    },
  }
}

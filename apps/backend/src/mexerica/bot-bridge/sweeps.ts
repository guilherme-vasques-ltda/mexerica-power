import { logError } from '@/lib/observability'

import { serveDueAgents } from './agent-sweep'
import { ringDueBells } from './bell'
import { revokeBlockedTeamLinks } from './team-block'

import type { Scope } from './store'

const TICK_MS = 5_000

type SweepOptions = {
  global: boolean
  allowed: readonly Scope[]
  disabledTeams: readonly string[]
}

/** Runs `pass` on its own timer while the bridge is on, one at a time; returns how to stop it. */
function startSweep(
  { global, allowed, disabledTeams }: SweepOptions,
  pass: (
    skipTeams: readonly string[],
    limit?: number,
    allowed?: readonly Scope[],
  ) => Promise<unknown>,
  failed: string,
): () => void {
  if (!global && !allowed.length) return () => {}
  let running = false
  const timer = setInterval(() => {
    if (running) return
    running = true
    void pass(disabledTeams, undefined, global ? undefined : allowed)
      .catch((error: unknown) => logError(failed, error))
      .finally(() => {
        running = false
      })
  }, TICK_MS)

  return () => clearInterval(timer)
}

/** The external Bots' background work: Grok's notices and the Capy and Devin chats. */
export async function startBridgeSweeps(options: SweepOptions): Promise<() => void> {
  await revokeBlockedTeamLinks(options.disabledTeams)
  const stops = [
    startSweep(options, ringDueBells, 'Bot bridge bell sweep failed'),
    startSweep(options, serveDueAgents, 'External agent sweep failed'),
  ]

  return () => {
    for (const stop of stops) stop()
  }
}

export function retryBridgeStartup(
  start: () => Promise<() => void>,
  retryMs = TICK_MS,
): () => void {
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let stop: (() => void) | undefined
  const attempt = () => {
    void start().then(
      (started) => {
        if (stopped) started()
        else stop = started
      },
      (error: unknown) => {
        if (stopped) return
        logError('Bot bridge startup failed', error)
        timer = setTimeout(attempt, retryMs)
      },
    )
  }

  attempt()

  return () => {
    stopped = true
    clearTimeout(timer)
    stop?.()
  }
}

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Whether an agent on this computer is in a turn, asked of its openab rather than read off the
// tunnel's traffic: a turn outlives the stream that started it (#5543).

import { anySessionRunning, runtimeSessions } from '../../mexerica/checkpoints/session-state.ts'

import type { LocalAgentProvider } from './agent-cli.ts'
import type { SocketLike, TunnelClientDeps } from './tunnel-streams.ts'

const IDLE_STATES = new Set<unknown>(['idle', 'dormant', 'interrupted'])

/** Every agent running here, or those of one provider, the added ones too, asked at once. */
export async function agentsInTurn(
  deps: Pick<TunnelClientDeps, 'status' | 'connectRuntime'>,
  only?: LocalAgentProvider,
): Promise<boolean> {
  const answers = await Promise.all(
    runtimeAgents(deps, only).map((socket) =>
      socket ? askInTurn(socket) : Promise.resolve(false),
    ),
  )

  return answers.some(Boolean)
}

/** Unlike `agentsInTurn`, an agent that runs and does not answer is not idle. One with no socket has
 * no process here. */
export async function agentsKnownIdle(deps: Pick<TunnelClientDeps, 'status' | 'connectRuntime'>) {
  const answers = await Promise.all(
    runtimeAgents(deps).map(async (socket) => {
      if (!socket) return true
      const sessions = await runtimeSessions(socket)

      return sessions?.every(({ state }) => IDLE_STATES.has(state)) === true
    }),
  )

  return answers.every(Boolean)
}

function runtimeAgents(
  deps: Pick<TunnelClientDeps, 'status' | 'connectRuntime'>,
  only?: LocalAgentProvider,
) {
  const { agents, instances = [], mexericaEngine } = deps.status()
  const runtimes: { provider: LocalAgentProvider; instanceId?: string }[] = [
    ...Object.keys(agents).map((provider) => ({ provider: provider as LocalAgentProvider })),
    ...instances,
    ...(mexericaEngine?.vps
      ? mexericaEngine.profiles.map(({ instanceId }) => ({
          provider: 'mexerica-engine' as LocalAgentProvider,
          instanceId,
        }))
      : []),
  ]

  return runtimes
    .filter(({ provider }) => !only || provider === only)
    .map(({ provider, instanceId }) => deps.connectRuntime('control', provider, instanceId))
}

/**
 * One openab's answer over a control connection (`_openab/runtime/state`). An agent that cannot
 * answer counts as idle, as the backend's Box update does: waiting on it could block for good.
 */
export async function askInTurn(socket: SocketLike, timeoutMs?: number): Promise<boolean> {
  return (await anySessionRunning(socket, timeoutMs)) === true
}

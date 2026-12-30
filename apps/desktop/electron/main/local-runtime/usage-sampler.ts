import { LOCAL_AGENT_PROVIDERS } from './agent-cli.ts'
import { CLAUDE_USAGE_UNSUPPORTED } from './agent-cli-usage.ts'
import { agentCliEnv } from './config.ts'
import { USAGE_SAMPLE_MS, USAGE_SIGN_IN_FLOOR_MS } from './controller-types.ts'

import type { LocalAgentProvider } from './agent-cli.ts'
import type { Agent, LocalRuntimeControllerDeps } from './controller-types.ts'

type Attempt = { at: number; inFlight: boolean }

/** Reads what is left of this computer's provider accounts on its own schedule,
 *  never in the way of an agent starting and never clearing a reading it
 *  already holds: a figure a few minutes old beats none, and the hold that
 *  protects the provider lives in Nuphos.
 *
 *  Every read goes through one floor, because the call sites cannot be trusted
 *  to pace themselves — a crash loop restarts an agent every second or two, and
 *  asking the provider that often is what stuck the hosted accounts on 429 in
 *  the first place. A sign-in is the one event that earns a shorter floor: the
 *  credential it just wrote is the whole point of reading again. */
export function createUsageSampler(
  agents: Record<LocalAgentProvider, Agent>,
  deps: {
    userEnv: () => Promise<NodeJS.ProcessEnv>
    agentHome?: (provider: LocalAgentProvider, env: NodeJS.ProcessEnv) => string | undefined
    readUsage: LocalRuntimeControllerDeps['readUsage']
    /** The agents this computer lists; the others are only read for the app, never sampled. */
    listed?: (provider: LocalAgentProvider) => boolean
  },
  onReading: () => void,
  now: () => number = Date.now,
): {
  sample: (provider: LocalAgentProvider) => Promise<void>
  reset: (provider: LocalAgentProvider) => void
  stop: () => void
} {
  let timer: ReturnType<typeof setInterval> | undefined
  const attempts = new Map<LocalAgentProvider, Attempt>()
  // Seen signed out since the last read: the sign-in that follows earns the short floor.
  const signedOut = new Set<LocalAgentProvider>()
  const sample = async (provider: LocalAgentProvider): Promise<void> => {
    const agent = agents[provider]
    const attempt = attempts.get(provider) ?? { at: 0, inFlight: false }

    // The first read arms the timer: nothing samples a computer that is not
    // running an agent yet.
    timer ??= setInterval(() => {
      for (const p of LOCAL_AGENT_PROVIDERS) void sample(p)
    }, USAGE_SAMPLE_MS).unref()
    if (deps.listed?.(provider) === false || !agent.cli?.installed || agent.cli.customProvider)
      return
    if (agent.cli.loggedIn === false) {
      signedOut.add(provider)

      return
    }
    const floor = signedOut.has(provider) ? USAGE_SIGN_IN_FLOOR_MS : USAGE_SAMPLE_MS

    if (attempt.inFlight || now() - attempt.at < floor) return
    signedOut.delete(provider)
    // The agent this answer belongs to. `stopAgent` bumps it, so a restart or a
    // signed-out user makes a late reply land on a generation that has moved on
    // — the records are mutated in place, so identity alone proves nothing.
    const generation = agent.generation

    // Stamped once, when the read starts. Re-stamping it on completion pushed
    // the next tick past the floor by however long the read took, which turned
    // a ten-minute cadence into twenty.
    const startedAt = now()

    const reading = { at: startedAt, inFlight: true }

    attempts.set(provider, reading)
    const result = await deps
      .userEnv()
      .then(async (env) => {
        const agentHome = deps.agentHome?.(provider, env)

        if (deps.agentHome && !agentHome) return undefined

        let accountKey: string | undefined
        const usage = await deps.readUsage(
          provider,
          agentHome
            ? agentCliEnv({
                provider,
                env,
                agentHome,
                cliPath: agent.cli && agent.cli.installed ? agent.cli.path : '',
              })
            : env,
          (key) => {
            accountKey = key
          },
        )

        return { usage, accountKey }
      })
      .catch(() => {})
      .finally(() => {
        reading.inFlight = false
      })

    if (
      !result ||
      (result.usage === undefined && agent.usage !== CLAUDE_USAGE_UNSUPPORTED) ||
      agent.generation !== generation ||
      attempts.get(provider) !== reading
    )
      return
    agent.usage = result.usage
    agent.usageAt = result.usage === undefined ? undefined : new Date(startedAt).toISOString()
    agent.usageAccountKey = result.accountKey
    onReading()
  }

  return {
    sample,
    reset: (provider) => {
      attempts.delete(provider)
      signedOut.delete(provider)
      agents[provider].usage = undefined
      agents[provider].usageAt = undefined
      agents[provider].usageAccountKey = undefined
    },
    stop: () => {
      if (timer) clearInterval(timer)
      timer = undefined
      attempts.clear()
      signedOut.clear()
    },
  }
}

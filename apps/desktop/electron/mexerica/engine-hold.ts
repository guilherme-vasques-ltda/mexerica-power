// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// While an agent's program is replaced (engine-updates-electron.ts) it can be missing for a moment, and
// on Windows for longer. A message for that agent waits for the end, and no update starts under one
// that is going.
import { LOCAL_AGENT_PROVIDERS } from '../main/local-runtime/providers.ts'

import type { LocalAgentProvider } from '../main/local-runtime/providers.ts'

/** The agent of this computer that `local_<user>_<device>[_<provider>[_<instance>]]` names. */
export function agentHere(
  runtimeId: string | undefined,
  deviceId: string,
): LocalAgentProvider | undefined {
  const [prefix, , device, name = 'claude-code'] = runtimeId?.split('_') ?? []

  if (prefix !== 'local' || device !== deviceId) return undefined

  return LOCAL_AGENT_PROVIDERS.find((provider) => provider === name)
}

export class EngineHold {
  private readonly updates = new Map<LocalAgentProvider, Promise<void>>()
  private readonly listeners = new Set<() => void>()
  private sends = 0

  updating(provider: LocalAgentProvider | undefined): boolean {
    return provider !== undefined && this.updates.has(provider)
  }

  /** A message is on its way to an agent of this computer. */
  busy(): boolean {
    return this.sends > 0
  }

  async update(provider: LocalAgentProvider, work: () => Promise<void>): Promise<void> {
    const done = work()

    this.updates.set(
      provider,
      done.catch(() => {}),
    )
    try {
      await done
    } finally {
      this.updates.delete(provider)
      for (const listener of this.listeners) listener()
    }
  }

  onUpdated(listener: () => void): void {
    this.listeners.add(listener)
  }

  /** Waits for an update of this agent to end; what it returns ends the send. */
  async send(provider: LocalAgentProvider | undefined, signal?: AbortSignal): Promise<() => void> {
    if (!provider) return () => {}
    const stopped = new Promise<void>((resolve) => {
      signal?.addEventListener('abort', () => resolve(), { once: true })
    })

    while (this.updates.has(provider) && !signal?.aborted)
      await Promise.race([this.updates.get(provider), stopped])
    let going = true

    this.sends += 1

    return () => {
      if (going) this.sends -= 1
      going = false
    }
  }
}

export const engineHold = new EngineHold()

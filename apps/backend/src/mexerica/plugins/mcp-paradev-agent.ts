// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { parse, state } from './mcp-common'

import type { Remote } from './adapter'
import type { McpClient } from './mcp-transport'

/** What a launched agent is doing, given what its workspace says (`current`). */
export async function agentState(
  client: McpClient,
  ref: Record<string, unknown>,
  current: Remote['status'],
): Promise<Remote['status']> {
  const wait = async (until?: 'working') =>
    state(
      parse(
        z.object({ state: z.string() }),
        await client.call('agents_wait', {
          ...ref,
          ...(until ? { until } : {}),
          timeoutSeconds: 1,
        }),
      ).state,
    )

  try {
    return await wait()
  } catch {
    // Waiting for the agent to settle fails while it works, and a host workspace carries no
    // agent status of its own, so ask whether it is working. Failing that, only what the
    // workspace says stands: it does not say this agent finished.
    return await wait('working').catch(() =>
      current === 'running' || current === 'waiting' ? current : 'unknown',
    )
  }
}

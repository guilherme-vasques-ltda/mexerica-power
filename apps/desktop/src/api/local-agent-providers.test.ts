import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AGENT_CAPABILITIES } from '../../../../packages/agent-capabilities/src/agent-capabilities.ts'

import type { CapabilityRow } from '../../../../packages/agent-capabilities/src/agent-capabilities.ts'

const table = AGENT_CAPABILITIES as unknown as Record<string, CapabilityRow>

/** The list is read once, when the module loads: a new URL loads it again. */
async function leftOut(load: string): Promise<readonly string[]> {
  const module = (await import(`./local-agent-providers.ts?${load}`)) as {
    WINDOWS_UNSUPPORTED_LOCAL_AGENT_PROVIDERS: readonly string[]
  }

  return module.WINDOWS_UNSUPPORTED_LOCAL_AGENT_PROVIDERS
}

test('Windows leaves out the same four', async () => {
  assert.deepEqual(await leftOut('today'), ['cursor', 'codebuddy', 'minimax', 'custom'])
})

test('the Windows list follows the table', async () => {
  const codex = table.codex!
  const custom = table.custom!
  const before = [codex.windows, custom.windows] as const

  try {
    codex.windows = 'none'
    custom.windows = 'native'
    assert.deepEqual(await leftOut('changed'), ['codex', 'cursor', 'codebuddy', 'minimax'])
  } finally {
    ;[codex.windows, custom.windows] = before
  }
})

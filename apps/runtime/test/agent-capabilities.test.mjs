// MEP-2767: the runtime and the capability table agree on which AI takes a message mid-turn.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { AGENT_CAPABILITIES } from '../../../packages/agent-capabilities/src/agent-capabilities.ts'
import { PROVIDERS } from '../image/acp-shim.mjs'

const source = (path) => readFileSync(new URL(`../image/${path}`, import.meta.url), 'utf8')

test('only an AI the table calls native takes a message mid-turn', () => {
  // Claude and Codex run their own adapters; the custom program may announce it by itself.
  const adapters = {
    'claude-code': source('claude-agent-acp/session-state.mjs').includes('nuphosSteer: true'),
    codex: source('codex-acp/patch-adapter.mjs').includes('steering: { supported: true }'),
  }
  const behindShim = Object.fromEntries(
    Object.entries(PROVIDERS).map(([name, entry]) => [name, Boolean(entry.promptSteering)]),
  )
  const runtime = { ...adapters, ...behindShim, 'mexerica-engine': false }

  assert.deepEqual(Object.keys(runtime).sort(), Object.keys(AGENT_CAPABILITIES).sort())
  for (const [provider, row] of Object.entries(AGENT_CAPABILITIES)) {
    if (provider === 'custom') continue
    assert.equal(row.midTurn === 'native', runtime[provider], provider)
  }
})

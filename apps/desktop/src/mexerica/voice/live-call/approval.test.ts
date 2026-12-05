import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import {
  VOICE_PATHS,
  VOICE_SENSITIVE,
  VOICE_SPACES,
  VOICE_TOOLS,
  voiceMayAllow,
} from './approval.ts'

type Policy = {
  tools: Record<string, string[]>
  paths: Record<string, string[]>
  sensitive: string[]
  spaces: number[]
  cases: { tool: string; input: unknown; allowed: boolean }[]
}

const policy = JSON.parse(
  readFileSync(
    new URL('../../../../../../mexerica/voice/approval-policy.json', import.meta.url),
    'utf8',
  ),
) as Policy

test('the lists match the one policy every app shares', () => {
  assert.deepEqual(Object.fromEntries(VOICE_TOOLS), policy.tools)
  assert.deepEqual(Object.fromEntries(VOICE_PATHS), policy.paths)
  assert.deepEqual([...VOICE_SENSITIVE], policy.sensitive)
  assert.deepEqual([...VOICE_SPACES], policy.spaces)
})

test('every shared case gets the same answer here', () => {
  for (const { tool, input, allowed } of policy.cases) {
    assert.equal(
      voiceMayAllow({ toolName: tool, input }),
      allowed,
      `${tool} ${JSON.stringify(input)}`,
    )
  }
})

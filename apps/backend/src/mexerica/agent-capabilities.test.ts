// MEP-2767. The two `@ts-expect-error` below are checked by `bun run typecheck`, not by `bun test`:
// if the table stopped refusing a missing row or capability, the typecheck would fail.
import { expect, test } from 'bun:test'

import { LOCAL_AGENT_PROVIDERS } from '@/lib/agent/devices/local-runtime/protocol'
import { OPENAB_PROVIDERS } from '@/lib/claude-code-preview/runtime-provider'

import {
  AGENT_CAPABILITIES,
  CAPABILITIES,
} from '../../../../packages/agent-capabilities/src/agent-capabilities.ts'
import { LOCAL_AGENT_PROVIDERS as DESKTOP_PROVIDERS } from '../../../desktop/src/api/local-agent-providers.ts'

import type { CapabilityRow } from '../../../../packages/agent-capabilities/src/agent-capabilities.ts'
import type { OpenAbProvider } from '@/lib/claude-code-preview/runtime-provider'

test('a made-up AI without a row does not compile', () => {
  // @ts-expect-error a new AI needs its row in the table
  const table: Record<OpenAbProvider | 'made-up', CapabilityRow> = AGENT_CAPABILITIES

  expect(table['made-up']).toBeUndefined()
})

test('a row without one capability does not compile', () => {
  const { windows: _windows, ...partialRow } = AGENT_CAPABILITIES.codex
  // @ts-expect-error a row needs every capability
  const row: CapabilityRow = partialRow

  expect(row.windows).toBeUndefined()
})

test('the table has exactly the AIs of every list', () => {
  const rows = Object.keys(AGENT_CAPABILITIES).toSorted((a, b) => a.localeCompare(b))
  const all = [...OPENAB_PROVIDERS, 'mexerica-engine'].toSorted((a, b) => a.localeCompare(b))

  expect(rows).toEqual(all)
  expect(
    [...LOCAL_AGENT_PROVIDERS, 'mexerica-engine'].toSorted((a, b) => a.localeCompare(b)),
  ).toEqual(all)
  expect([...DESKTOP_PROVIDERS, 'mexerica-engine'].toSorted((a, b) => a.localeCompare(b))).toEqual(
    all,
  )
  for (const row of Object.values(AGENT_CAPABILITIES))
    expect(Object.keys(row)).toEqual([...CAPABILITIES])
})

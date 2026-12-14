import { expect, test } from 'bun:test'

import { serializeConversationForViewer } from '@/routes/agent/conversation-view'
import { listRow } from '@/routes/agent/list-row'

import { ENGINE } from './report'
import { useEnabledEngine } from './test-enabled'
import { bot, embedded, external, owner, sourcePick } from './test-installations'

import type { NuphosUser } from '@/lib/identity'

useEnabledEngine()

test('only the owner gets the Bot return address, without the saved model settings', () => {
  const doc = {
    ...bot('first'),
    agentRuntime: ENGINE,
    runtimeId: embedded.id,
    mexericaPreviousEngine: { runtimeId: external.id, config: sourcePick },
  }

  for (const id of [owner, 'member']) {
    const detail = serializeConversationForViewer(
      doc,
      { id } as NuphosUser,
      new Map(),
      null,
      id === owner ? 'owner' : 'view',
    )

    for (const row of [detail, listRow(detail)]) {
      expect(row).not.toHaveProperty('mexericaPreviousEngine')
      if (id === owner) expect(row).toHaveProperty('engineReturnRuntimeId', external.id)
      else expect(row).not.toHaveProperty('engineReturnRuntimeId')
    }
  }
})

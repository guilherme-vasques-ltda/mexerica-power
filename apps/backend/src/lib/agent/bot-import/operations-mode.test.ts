// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { beforeEach, expect, test } from 'bun:test'

import { noConversationCredentials } from '@/lib/agent/db/credential-access'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAutoModeStore } from '@/lib/test/doubles/auto-mode-store'
import { useChannelChat } from '@/lib/test/doubles/channel-chat'
import { useDbChannels } from '@/lib/test/doubles/db-channels'

import { newImportBatch } from './batch'
import { botBundleSchema } from './manifest'

import type { BotBundleArchive } from './archive'

// Imported after the doubles above register, so operations binds to them.
const { importOperations } = await import('./operations')

const TEAM = '0123456789abcdef01234567'
const owner = { userId: 'alice', teamId: TEAM, runtimeId: 'runtime', agentRuntime: 'codex' }
let created = new Set<string>()
let shells: { bot?: { madeByOwner?: true } }[] = []
let modes: { sessionId: string; userId: string; bypass: boolean }[] = []

useAgentDb({
  // A Bot exists once createBot has stored it; before that the import makes it.
  getConversationBySessionId: (sessionId) =>
    Promise.resolve(
      created.has(sessionId)
        ? { sessionId, userId: 'alice', teamId: TEAM, kind: 'channel' }
        : undefined,
    ),
  updateBotSelf: () => {
    throw new Error('Import must not overwrite edited instructions')
  },
  upsertConversationShell: (shell) => {
    created.add(shell.sessionId)
    shells.push(shell)

    return Promise.resolve()
  },
  agentConversations: () => ({ updateOne: () => Promise.resolve({ matchedCount: 1 }) }),
})
useAutoModeStore({
  initializeSessionBypass: (sessionId, userId, bypass) => {
    modes.push({ sessionId, userId, bypass })

    return Promise.resolve()
  },
})
useDbChannels({ addChannelAgent: () => Promise.resolve() })
useChannelChat({ postChannelMessage: () => Promise.resolve(true) })

beforeEach(() => {
  created = new Set()
  modes = []
  shells = []
})

function importOf(application: 'nuphos-template' | 'grok-bot' | 'mexerica-migration') {
  const manifest = botBundleSchema.parse({
    format: 'nuphos-bot-bundle',
    version: 1,
    source:
      application === 'nuphos-template'
        ? { application, templateId: 'research-desk', version: '1.0.0' }
        : application === 'mexerica-migration'
          ? { application, origin: 'openbot' }
          : { application, exportedAt: '2026-11-25T00:00:00Z' },
    bots: [{ key: 'research', name: 'Research', instructions: 'Write cited briefs.' }],
  })
  const batch = newImportBatch(owner, 'digest', manifest)
  const archive: BotBundleArchive = {
    digest: 'digest',
    manifest,
    files: new Map(),
    expandedBytes: 0,
  }
  const item = batch.items[0]!

  return {
    item,
    apply: () =>
      importOperations(batch, archive, async () => {}).bot(manifest.bots[0]!, item, true),
  }
}

test.each(['nuphos-template', 'grok-bot'] as const)(
  'a Bot imported from %s starts without Full Access or inherited accounts',
  async (application) => {
    const { item, apply } = importOf(application)

    await apply()
    expect(shells[0]).toMatchObject({
      instructions: 'Write cited briefs.',
      credentialAccess: noConversationCredentials('alice'),
    })
    expect(shells[0]?.bot?.madeByOwner).toBeUndefined()

    expect(modes).toEqual([{ sessionId: item.sessionId, userId: 'alice', bypass: false }])
  },
)

test('a retried import keeps the mode the Bot already has', async () => {
  const { apply } = importOf('nuphos-template')

  await apply()
  await apply()

  // The Bot exists by the retry, so it is not created, and its mode is not set, again.
  expect(modes).toHaveLength(1)
})

test('signed-in migrations start without Full Access or automatic account inheritance', async () => {
  const { item, apply } = importOf('mexerica-migration')

  await apply()

  expect(modes).toEqual([{ sessionId: item.sessionId, userId: 'alice', bypass: false }])
  expect(shells[0]?.bot).toMatchObject({ migratedBot: true })
  expect(shells[0]?.bot?.madeByOwner).toBeUndefined()
})

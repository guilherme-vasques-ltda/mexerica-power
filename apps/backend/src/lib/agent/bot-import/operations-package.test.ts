// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A complete package goes through the same import, but what it brings stays with the new Bot.
import { afterAll, beforeEach, expect, spyOn, test } from 'bun:test'

import * as skillStore from '@/lib/agent/skill-store/service'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAutoModeStore } from '@/lib/test/doubles/auto-mode-store'
import { useChannelChat } from '@/lib/test/doubles/channel-chat'
import { useDbChannels } from '@/lib/test/doubles/db-channels'
import { useTriggerService } from '@/lib/test/doubles/trigger-service'
import { mongoPackageStore } from '@/mexerica/bot-packages/store'
import { packageArchive } from '@/mexerica/bot-packages/test-support'

import { newImportBatch } from './batch'

import type { InstalledPackage } from '@/mexerica/bot-packages/model'

const TEAM = '0123456789abcdef01234567'
const owner = { userId: 'alice', teamId: TEAM, runtimeId: 'runtime', agentRuntime: 'codex' }
const installs: { owner: object; installed: InstalledPackage }[] = []
const triggers: { name: string; enabled: boolean }[] = []
const updates: Record<string, unknown>[] = []
let created = new Set<string>()

useAgentDb({
  getConversationBySessionId: (sessionId) =>
    Promise.resolve(
      created.has(sessionId) ? { sessionId, userId: 'alice', teamId: TEAM } : undefined,
    ),
  updateBotSelf: (_session, _user, _team, update) => {
    updates.push(update as Record<string, unknown>)

    return Promise.resolve(true)
  },
  upsertConversationShell: (shell) => {
    created.add(shell.sessionId)
    updates.push({ instructions: shell.instructions })

    return Promise.resolve()
  },
  agentConversations: () => ({ updateOne: () => Promise.resolve({ matchedCount: 1 }) }),
})
useAutoModeStore({ initializeSessionBypass: () => Promise.resolve() })
useDbChannels({ addChannelAgent: () => Promise.resolve() })
useChannelChat({ postChannelMessage: () => Promise.resolve(true) })
useTriggerService({
  createTrigger: (input) => {
    triggers.push(input as never)

    return Promise.resolve({ id: 't1', name: input.name })
  },
})
const install = spyOn(mongoPackageStore, 'install').mockImplementation((to, installed) => {
  installs.push({ owner: to, installed })

  return Promise.resolve()
})
const personalSkills = spyOn(skillStore, 'putSkillObjects').mockResolvedValue([])

const { importOperations } = await import('./operations')

afterAll(() => {
  install.mockRestore()
  personalSkills.mockRestore()
})
beforeEach(() => {
  created = new Set()
  for (const list of [installs, triggers, updates]) list.length = 0
})

test('every element lands in the new Bot, routines off and nothing in the person’s skills', async () => {
  const { manifest, files } = packageArchive({ bot: { greeting: undefined } })
  const batch = newImportBatch(owner, 'digest', manifest)
  const item = batch.items[0]!

  await importOperations(
    batch,
    { digest: 'digest', manifest, files, expandedBytes: 0 },
    async () => {},
  ).bot(manifest.bots[0]!, item, true)

  expect(updates).toContainEqual({ instructions: 'You help a small shop answer people.' })
  expect(installs).toHaveLength(1)
  expect(installs[0]?.owner).toEqual({ botId: item.sessionId, teamId: TEAM, ownerId: 'alice' })
  expect(installs[0]?.installed.skills).toHaveLength(2)
  expect(installs[0]?.installed.commands).toHaveLength(2)
  expect(installs[0]?.installed.memories).toHaveLength(2)
  expect(triggers).toMatchObject([{ name: 'Daily', enabled: false }])
  expect(personalSkills).not.toHaveBeenCalled()
})

test('import keeps explicit empty and named scopes without changing old routines', async () => {
  const original = packageArchive().manifest.bots[0]!.schedules[0]!
  const { manifest, files } = packageArchive({
    bot: {
      greeting: undefined,
      schedules: [
        original,
        { ...original, key: 'public', name: 'Public', connections: [] },
        { ...original, key: 'email', name: 'Email', connections: ['gmail'] },
      ],
    },
  })
  const batch = newImportBatch(owner, 'digest', manifest)

  await importOperations(
    batch,
    { digest: 'digest', manifest, files, expandedBytes: 0 },
    async () => {},
  ).bot(manifest.bots[0]!, batch.items[0]!, true)

  const { privateChatId: packageChatId } = batch.items[0]!

  expect(packageChatId).toBeString()
  expect(triggers[0]).not.toHaveProperty('packageConnections')
  expect(triggers.slice(1)).toMatchObject([
    { name: 'Public', enabled: false, packageConnections: [], packageChatId },
    { name: 'Email', enabled: false, packageConnections: ['gmail'], packageChatId },
  ])
})

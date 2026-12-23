// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import * as nativeStore from '@/lib/agent/memory-native/store'
import { getMemoryProvider } from '@/lib/agent/memory-slots'
import * as activity from '@/lib/agent/memory-slots/preview-activity-store'
import * as runtime from '@/lib/agent/memory-slots/runtime'
import * as admission from '@/lib/agent/run-admission'
import * as runStore from '@/lib/agent/run-store'
import * as triggerDb from '@/lib/agent/trigger-db'
import * as identity from '@/lib/identity'
import * as links from '@/mexerica/internal-audience'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useRedis } from '@/lib/test/doubles/redis'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import * as rooms from '@/mexerica/drive/turn-audience'
import * as settings from '@/mexerica/memory-control/settings'

import * as bridge from '../run-frame-bridge'

import { previewAiSdkToolSets } from './index'
import { memoryAudience } from './memory-audience'

import type { PreviewToolContext } from '../preview-tool-context'
import type { AgentConversation } from '@/lib/agent/db'
import type { MemoryProvider, MemoryToolContext } from '@/lib/agent/memory-slots/types'
import type { Mock } from 'bun:test'

const ctx: PreviewToolContext = {
  userId: 'owner',
  teamId: 'team',
  sessionId: 'bot',
  turnKey: 'turn',
  turnOrigin: 'user',
  // Mexerica (MEP-716): a direct owner turn is stamped as the person's own.
  turnHuman: true,
  locale: 'en',
}
let conversation: AgentConversation
let channels: string[] | null
let providerId: string
let duringCall: () => void | Promise<void>
let output: unknown
let eventScope: 'personal' | 'team'
let redis: boolean
let executed: Mock<(...args: any[]) => any>
let published: Mock<(...args: any[]) => any>
let recorded: Mock<(...args: any[]) => any>
const spies: { mockRestore(): void }[] = []

useAgentDb({
  getConversationMemoryProvider: async () => providerId,
  getConversationBySessionId: async () => conversation,
  recordAgentEvent: () => {},
})
useRedis({ redisEnabled: () => redis })
useReservedBoundary(noReservedBots)

beforeEach(() => {
  conversation = {
    sessionId: 'bot',
    userId: 'owner',
    teamId: 'team',
    avatar: 'bot',
    generalAccess: 'none',
    participantIds: [],
    claudeCodePreviewContext: {
      activeTurnKey: 'turn',
      activeTurnOrigin: 'user',
      activeTurnHuman: true,
    },
  } as unknown as AgentConversation
  channels = []
  providerId = 'native'
  eventScope = 'personal'
  redis = false
  duringCall = () => {}
  output = { ok: true, memoryId: 'secret', kind: 'record', scope: 'personal', text: 'private fact' }
  executed = mock(async (_name: string, _input: unknown, context: MemoryToolContext) => {
    context.observer.fetched({ id: 'secret', scope: eventScope, label: 'private fact' })
    context.observer.saved({
      id: 'secret',
      scope: eventScope,
      title: 'private fact',
      action: 'created',
    })
    await duringCall()

    return output
  })
  published = mock(async () => {})
  recorded = mock(async () => {})
  const provider = {
    tools: {
      create: (context: MemoryToolContext) =>
        Object.fromEntries(
          ['memory_get', 'save_memory', 'vendor_lookup'].map((name) => [
            name,
            {
              execute: (input: unknown) => executed(name, input, context),
            },
          ]),
        ),
    },
    records: { get: async (id: string) => (id === 'team-id' ? { id } : null) },
  } as unknown as MemoryProvider

  spies.push(
    spyOn(settings, 'memoryAllowed').mockResolvedValue(true),
    spyOn(rooms, 'internalChannel').mockImplementation(
      async (_bot, channel) => channel === 'group',
    ),
    spyOn(runtime, 'resolveTurnFromStamp').mockImplementation(async () => ({
      kind: 'active',
      providerId,
      provider,
      source: 'session',
    })),
    spyOn(admission, 'activeRunForSession').mockImplementation(async () => ({
      streamId: 'stream',
      actorUserId: 'owner',
      startedAt: '',
      channelIds: channels!,
    })),
    spyOn(runStore, 'knownRunChannels').mockImplementation(async () => channels),
    spyOn(rooms, 'internalBot').mockImplementation(async (_bot, chat) => chat === 'owner-dm'),
    spyOn(links, 'externalLinks').mockResolvedValue(new Set<string>()),
    spyOn(bridge, 'publishPreviewFrame').mockImplementation(published),
    spyOn(activity, 'recordPreviewMemoryActivity').mockImplementation(recorded),
  )
})
afterEach(() => {
  for (const spy of spies.splice(0).reverse()) spy.mockRestore()
})

async function tool(name = 'memory_get', context = ctx) {
  const sets = await previewAiSdkToolSets(context)

  return (sets.memory![name] as { execute: (input: unknown, options: unknown) => Promise<unknown> })
    .execute
}
const options = { toolCallId: 'call', messages: [] }

test('a private Bot topic grants neither memory lookup nor saving, even on a signed-in turn', async () => {
  const { avatar: _, ...task } = conversation

  conversation = { ...task, metadata: { source: 'app' } }
  expect(links.privateAppTask(conversation, ctx, new Set())).toBe(true)
  expect(await memoryAudience(ctx)).toBe('private')
  conversation.botTopicOf = 'main-bot'
  expect(links.privateAppTask(conversation, ctx, new Set())).toBe(false)
  expect(await memoryAudience(ctx)).toBeNull()

  for (const name of ['memory_get', 'save_memory', 'vendor_lookup']) {
    expect(
      await (
        await tool(name)
      )({ scope: 'personal', query: 'private fact' }, options),
    ).toMatchObject({ ok: false })
  }
  expect(executed).not.toHaveBeenCalled()
  expect(published).not.toHaveBeenCalled()
  expect(recorded).not.toHaveBeenCalled()
})

for (const provider of ['native', 'vendor']) {
  test(`${provider}: group wakes refuse personal get and save before execution`, async () => {
    providerId = provider
    channels = ['group']
    for (const name of ['memory_get', 'save_memory']) {
      expect(
        await (
          await tool(name)
        )({ scope: 'personal', query: 'private' }, options),
      ).toMatchObject({ ok: false })
    }
    expect(executed).not.toHaveBeenCalled()
    expect(published).not.toHaveBeenCalled()
    expect(recorded).not.toHaveBeenCalled()
  })
  test(`${provider}: private owner access remains available`, async () => {
    providerId = provider
    expect(await (await tool())({ query: 'private' }, options)).toEqual(output)
    expect(published).toHaveBeenCalled()
  })
  test(`${provider}: recheck after execution suppresses hits and buffered activity`, async () => {
    providerId = provider
    duringCall = () => {
      channels = ['group']
    }
    expect(await (await tool())({ query: 'private' }, options)).toMatchObject({ ok: false })
    expect(published).not.toHaveBeenCalled()
    expect(recorded).not.toHaveBeenCalled()
  })
}

test('reads the audience at execution, not tool assembly', async () => {
  const execute = await tool()

  channels = ['group']
  expect(await execute({ scope: 'personal', query: 'private' }, options)).toMatchObject({
    ok: false,
  })
  expect(executed).not.toHaveBeenCalled()
})

test('sole verified owner bot DM allows private reads; mixed channels do not', async () => {
  conversation.claudeCodePreviewContext!.activeTurnOrigin = 'trigger'
  channels = ['owner-dm']
  expect(await (await tool())({ scope: 'personal', query: 'private' }, options)).toEqual(output)
  channels.push('group')
  expect(await (await tool())({ scope: 'personal', query: 'private' }, options)).toMatchObject({
    ok: false,
  })
})

test('shared conversations, external triggers, Slack, missing audience and stale turns refuse private memory', async () => {
  const mutations = [
    () => {
      conversation.avatar = undefined
      conversation.generalAccess = 'view'
    },
    () => {
      conversation.avatar = undefined
      conversation.generalAccess = undefined
    },
    () => {
      conversation.participantIds = ['guest']
      conversation.avatar = undefined
    },
    () => {
      conversation.kind = 'channel'
    },
    () => {
      conversation.external = 'slack'
    },
    () => {
      conversation.claudeCodePreviewContext!.activeTurnOrigin = 'trigger'
    },
    () => {
      conversation.claudeCodePreviewContext!.activeTurnKey = 'another-turn'
    },
    () => {
      channels = null
      redis = true
    },
  ]

  for (const change of mutations) {
    const original = structuredClone(conversation)

    change()
    expect(await (await tool())({ scope: 'personal', query: 'private' }, options)).toMatchObject({
      ok: false,
    })
    conversation = original
    channels = []
    redis = false
  }
  expect(
    await (
      await tool('memory_get', {
        ...ctx,
        slackThread: { teamId: 's', channelId: 's', threadTs: 's' },
      })
    )({ query: 'private', scope: 'personal' }, options),
  ).toMatchObject({ ok: false })
  expect(executed).not.toHaveBeenCalled()
})

test('a verified scheduled turn may search team memory only while its schedule is live', async () => {
  const id = new ObjectId()
  const lookup = mock(async (_filter: unknown): Promise<{ _id: ObjectId } | null> => ({ _id: id }))

  spies.push(
    spyOn(identity, 'getTeamMembership').mockResolvedValue({ role: 'EDITOR' } as never),
    spyOn(triggerDb, 'agentTriggers').mockReturnValue({ findOne: lookup } as never),
  )
  conversation.claudeCodePreviewContext = {
    activeTurnKey: 'turn',
    activeTurnOrigin: 'trigger',
    activeScheduledTriggerId: id.toHexString(),
  }
  eventScope = 'team'
  output = { ok: true, kind: 'search', results: [{ scope: 'team', text: 'plan' }] }
  const execute = await tool()

  expect(await execute({ query: 'plan' }, options)).toEqual(output)
  expect(lookup.mock.calls[0]![0]).toMatchObject({
    _id: id,
    userId: 'owner',
    teamId: 'team',
    enabled: true,
    triggerType: 'cron',
    targetSessionId: 'bot',
  })
  expect(executed.mock.calls[0]![1]).toMatchObject({ scope: 'team' })
  expect(await execute({ query: 'self', scope: 'personal' }, options)).toMatchObject({ ok: false })
  expect(await (await tool('save_memory'))({ text: 'plan', scope: 'team' }, options)).toMatchObject(
    { ok: false },
  )
  expect(executed).toHaveBeenCalledTimes(1)
  duringCall = () => {
    lookup.mockResolvedValue(null)
  }
  expect(await execute({ query: 'plan' }, options)).toMatchObject({ ok: false })
  expect(await execute({ query: 'plan' }, options)).toMatchObject({ ok: false })
  expect(executed).toHaveBeenCalledTimes(2)
})

test('automatically created sessions require an isolated live schedule, never a private grant', async () => {
  delete conversation.avatar
  conversation.metadata = { source: 'agent.trigger' } as AgentConversation['metadata']
  const id = new ObjectId()

  spies.push(
    spyOn(identity, 'getTeamMembership').mockResolvedValue({ role: 'EDITOR' } as never),
    spyOn(triggerDb, 'agentTriggers').mockReturnValue({
      findOne: async () => ({ _id: id }),
    } as never),
  )
  expect(await memoryAudience(ctx)).toBeNull()
  conversation.claudeCodePreviewContext = {
    activeTurnKey: 'turn',
    activeTurnOrigin: 'trigger',
    activeScheduledTriggerId: id.toHexString(),
  }
  expect(await memoryAudience(ctx)).toBe('team')
  channels = ['bot']
  expect(await memoryAudience(ctx)).toBeNull()
  channels = []
  conversation.metadata = { source: 'mcp' } as AgentConversation['metadata']
  expect(await memoryAudience(ctx)).toBeNull()
})

test('legacy public marks follow the effective bot setting in a DM and a group', async () => {
  const saved = config.mexericaPublicBots.enabled

  conversation.public = true
  try {
    for (const enabled of [true, false]) {
      config.mexericaPublicBots.enabled = enabled
      channels = ['owner-dm']
      expect(await memoryAudience(ctx)).toBe(enabled ? null : 'private')
      channels = ['group']
      expect(await memoryAudience(ctx)).toBe(enabled ? null : 'team')
    }
  } finally {
    config.mexericaPublicBots.enabled = saved
  }
})

test('shared native searches are team scoped; group wakes cannot save team memory', async () => {
  channels = ['group']
  eventScope = 'team'
  output = {
    ok: true,
    kind: 'search',
    results: [{ scope: 'team', text: 'playbook' }],
    teamExperience: [{ memoryId: 'team-id' }],
  }
  expect(await (await tool())({ query: 'playbook' }, options)).toEqual(output)
  expect(executed.mock.calls[0]![1]).toMatchObject({ scope: 'team' })
  output = { ok: true, scope: 'team', memoryId: 'team-id' }
  expect(
    await (
      await tool('save_memory')
    )({ scope: 'team', text: 'shared fact' }, options),
  ).toMatchObject({ ok: false })
})

test('shared ID reads require verified team membership of the memory', async () => {
  channels = ['group']
  expect(await (await tool())({ memoryId: 'secret', scope: 'team' }, options)).toMatchObject({
    ok: false,
  })
  expect(executed).not.toHaveBeenCalled()
  eventScope = 'team'
  output = { ok: true, kind: 'gene', memoryId: 'team-id', gene: { title: 'playbook' } }
  expect(await (await tool())({ memoryId: 'team-id' }, options)).toEqual(output)
})

test('unknown provider contracts fail closed in shared turns, including custom tools', async () => {
  channels = ['group']
  providerId = 'vendor'
  expect(await (await tool('vendor_lookup'))({ scope: 'team' }, options)).toMatchObject({
    ok: false,
  })
  expect(executed).not.toHaveBeenCalled()
})

test('private ordinary owner turns and legacy owner-only bot sessions remain usable', async () => {
  delete conversation.avatar
  expect(await (await tool())({ query: 'private' }, options)).toEqual(output)
  conversation.avatar = 'bot'
  delete conversation.generalAccess
  expect(
    await (
      await tool('save_memory')
    )({ scope: 'personal', text: 'private fact' }, options),
  ).toEqual(output)
})

test('live Slack bindings, unavailable lookups, and missing run actor fail closed', async () => {
  const binding = spyOn(links, 'externalLinks').mockResolvedValue(new Set(['bot']))

  spies.push(binding)
  expect(await (await tool())({ scope: 'personal', query: 'private' }, options)).toMatchObject({
    ok: false,
  })
  binding.mockRejectedValue(new Error('unavailable'))
  expect(await (await tool())({ scope: 'personal', query: 'private' }, options)).toMatchObject({
    ok: false,
  })
  binding.mockResolvedValue(new Set<string>())
  spies.push(spyOn(admission, 'activeRunForSession').mockResolvedValue(null))
  expect(await (await tool())({ query: 'private' }, options)).toMatchObject({ ok: false })
  expect(executed).not.toHaveBeenCalled()
})

test('Redis audience overrides a stale local empty channel set', async () => {
  redis = true
  channels = ['group']
  spies.push(
    spyOn(admission, 'activeRunForSession').mockResolvedValue({
      streamId: 'stream',
      actorUserId: 'owner',
      startedAt: '',
      channelIds: [],
    }),
  )
  expect(await (await tool())({ scope: 'personal', query: 'private' }, options)).toMatchObject({
    ok: false,
  })
  expect(executed).not.toHaveBeenCalled()
})

test('unexpected personal output or events from a team operation never reach activity', async () => {
  channels = ['group']
  expect(await (await tool())({ query: 'playbook' }, options)).toMatchObject({ ok: false })
  expect(published).not.toHaveBeenCalled()
  output = { ok: true, kind: 'search', results: [] }
  expect(await (await tool())({ query: 'playbook' }, options)).toMatchObject({ ok: false })
  expect(recorded).not.toHaveBeenCalled()
})

test('audience change during activity flush suppresses the result and remaining activity', async () => {
  published.mockImplementation(async () => {
    channels = ['group']
  })
  expect(await (await tool())({ query: 'private' }, options)).toMatchObject({ ok: false })
  // The already dispatched fetched event cannot be retracted; the saved event is withheld.
  expect(recorded).toHaveBeenCalledTimes(1)
})

test('concurrent invocations do not flush another call’s private activity', async () => {
  let release!: () => void
  const waiting = new Promise<void>((resolve) => {
    release = resolve
  })
  let started!: () => void
  const ready = new Promise<void>((resolve) => {
    started = resolve
  })

  executed.mockImplementation(
    async (_name: string, input: { query: string }, context: MemoryToolContext) => {
      context.observer.fetched({ id: input.query, scope: 'personal', label: input.query })
      if (input.query === 'slow') {
        started()
        await waiting
      }

      return { ok: true, text: input.query }
    },
  )
  const execute = await tool()
  const slow = execute({ query: 'slow' }, options)

  await ready
  expect(await execute({ query: 'fast' }, options)).toMatchObject({ ok: true })
  expect(JSON.stringify(recorded.mock.calls)).not.toContain('slow')
  channels = ['group']
  release()
  expect(await slow).toMatchObject({ ok: false })
  expect(JSON.stringify(recorded.mock.calls)).not.toContain('slow')
})

test('provider errors after an audience change do not expose private messages or activity', async () => {
  duringCall = () => {
    channels = ['group']
    throw new Error('private fact')
  }
  const result = await (await tool())({ query: 'private' }, options)

  expect(result).toMatchObject({ ok: false })
  expect(JSON.stringify(result)).not.toContain('private fact')
  expect(recorded).not.toHaveBeenCalled()
  expect(published).not.toHaveBeenCalled()
})

test('real native preview searches team storage; only direct owner turns can save', async () => {
  channels = ['group']
  const provider = getMemoryProvider('native')!
  const search = mock(async (..._args: Parameters<typeof nativeStore.searchMemoryRecords>) => [])
  const save = mock(async (_input: Parameters<typeof nativeStore.createMemoryRecord>[0]) => ({
    ok: true as const,
    memoryId: 'saved',
    existing: false,
  }))

  spies.push(
    spyOn(runtime, 'resolveTurnFromStamp').mockResolvedValue({
      kind: 'active',
      providerId: 'native',
      provider,
      source: 'session',
    }),
    spyOn(nativeStore, 'searchMemoryRecords').mockImplementation(search),
    spyOn(nativeStore, 'searchTeamPlaybooks').mockResolvedValue([]),
    spyOn(nativeStore, 'recordMemoryFetches').mockResolvedValue(undefined),
    spyOn(nativeStore, 'createMemoryRecord').mockImplementation(save),
    spyOn(identity, 'getTeamMembership').mockResolvedValue({ role: 'EDITOR' } as never),
  )
  expect(await (await tool())({ label: 'search', query: 'shared fact' }, options)).toMatchObject({
    ok: true,
    kind: 'search',
    results: [],
  })
  expect(search.mock.calls[0]).toEqual([
    'owner',
    'team',
    'shared fact',
    8,
    { tags: undefined, scope: 'team', sessionId: 'bot' },
  ])
  channels = []
  delete conversation.avatar
  conversation.generalAccess = 'view'
  expect(
    await (
      await tool('save_memory')
    )(
      {
        label: 'save',
        scope: 'team',
        type: 'fact',
        tags: [],
        text: 'shared fact',
        title: 'Fact',
        keywords: ['fact'],
      },
      options,
    ),
  ).toMatchObject({ ok: true, scope: 'team' })
  expect(save.mock.calls[0]![0]).toMatchObject({ scope: 'team', ownerUserId: null, teamId: 'team' })
  expect(
    await (
      await tool('save_memory')
    )({ label: 'save', scope: 'personal', text: 'private fact' }, options),
  ).toMatchObject({ ok: false })
  expect(save).toHaveBeenCalledTimes(1)
})

test('owner-DM membership does not authorize an unknown origin', async () => {
  channels = ['owner-dm']
  delete conversation.claudeCodePreviewContext!.activeTurnOrigin
  expect(await (await tool())({ scope: 'personal', query: 'private' }, options)).toMatchObject({
    ok: false,
  })
  expect(executed).not.toHaveBeenCalled()
})

test('external, Slack and unknown wakes cannot auto-publish team methods', async () => {
  eventScope = 'team'
  output = { ok: true, scope: 'team' }
  const execute = await tool('save_memory')

  for (const mutation of [
    () => {
      conversation.claudeCodePreviewContext!.activeTurnOrigin = 'trigger'
    },
    () => {
      conversation.external = 'slack'
    },
    () => {
      channels = ['group']
    },
    () => {
      delete conversation.claudeCodePreviewContext!.activeTurnOrigin
    },
    () => {
      channels = null
      redis = true
    },
  ]) {
    const original = structuredClone(conversation)

    mutation()
    expect(await execute({ scope: 'team', gene: { title: 'Method' } }, options)).toMatchObject({
      ok: false,
    })
    conversation = original
    channels = []
    redis = false
  }
  spies.push(spyOn(links, 'externalLinks').mockResolvedValue(new Set(['bot'])))
  expect(await execute({ scope: 'team', gene: { title: 'Method' } }, options)).toMatchObject({
    ok: false,
  })
  expect(executed).not.toHaveBeenCalled()
  expect(recorded).not.toHaveBeenCalled()
})

test('pausing or making a task temporary suppresses access', async () => {
  spyOn(settings, 'memoryAllowed').mockResolvedValue(false)
  expect(await (await tool())({ query: 'private' }, options)).toMatchObject({ ok: false })
  expect(executed).not.toHaveBeenCalled()
})

test('only the private BERGA marker is allowed alongside app tasks', async () => {
  delete conversation.avatar
  conversation.metadata = { source: 'agent.berga' } as AgentConversation['metadata']
  const execute = await tool()

  expect(await execute({ scope: 'personal', query: 'private' }, options)).toEqual(output)
  conversation.metadata = { source: 'other' } as AgentConversation['metadata']
  expect(await execute({ scope: 'personal', query: 'private' }, options)).toMatchObject({
    ok: false,
  })
})

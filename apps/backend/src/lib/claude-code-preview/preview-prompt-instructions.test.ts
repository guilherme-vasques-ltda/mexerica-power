// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import '@/routes/agent'

import { expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { fallbackTitle } from '@/lib/agent/title-fallback'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useDb as useDatabase } from '@/lib/test/doubles/db'
import { useModels } from '@/lib/test/doubles/models'
import { createFakeInstructionsCollection } from '@/lib/test/fake-instructions-collection'
import * as botTopics from '@/mexerica/bot-topics/store'

import type { AgentConversation } from '@/lib/agent/db'

const TEAM_ID = new ObjectId()
const collection = createFakeInstructionsCollection()

useDatabase({
  db: () =>
    ({
      collection: (name: string) => ({
        findOne: async () => (name === 'teams' ? { instructionsOff: false } : null),
      }),
    }) as never,
})
useModels({ agentInstructions: () => collection })

// A new Task's record, once its first turn has stored it; absent before that.
let taskRecord: AgentConversation | null = null

const useDb = useAgentDb({ getConversationBySessionId: () => Promise.resolve(taskRecord) })

const { buildPreviewSystemPrompt } = await import('./preview-prompt')
const { BotTopicPromptUnavailable, instructionsUpdate } = await import('@/lib/instructions/prompt')

const now = new Date()

collection.docs.push(
  {
    _id: new ObjectId(),
    teamId: TEAM_ID,
    scope: 'team',
    userId: null,
    title: 'Change policy',
    content: 'Open a Plan before any production change.',
    enabled: true,
    createdAt: now,
    updatedAt: now,
    createdBy: 'admin',
    updatedBy: 'admin',
  },
  {
    _id: new ObjectId(),
    teamId: TEAM_ID,
    scope: 'personal',
    userId: 'user-1',
    title: 'Answer style',
    content: 'Lead with the answer.',
    enabled: true,
    createdAt: now,
    updatedAt: now,
    createdBy: 'user-1',
    updatedBy: 'user-1',
  },
)

for (const provider of ['claude-code', 'codex'] as const) {
  test(`${provider} sessions carry the acting member's instructions`, async () => {
    const prompt = await buildPreviewSystemPrompt({
      provider,
      userId: 'user-1',
      teamId: TEAM_ID.toHexString(),
      sessionId: 'conv-1',
      locale: 'en',
    })

    expect(prompt).toContain('<nuphos_instructions>')
    expect(prompt).toContain('### Change policy\n\nOpen a Plan before any production change.')
    expect(prompt).toContain('### Answer style\n\nLead with the answer.')
  })
}

test('another member of the team does not receive personal instructions', async () => {
  const prompt = await buildPreviewSystemPrompt({
    userId: 'user-2',
    teamId: TEAM_ID.toHexString(),
    sessionId: 'conv-2',
    locale: 'en',
  })

  expect(prompt).toContain('### Change policy')
  expect(prompt).not.toContain('Answer style')
})

// A runtime restarts a live agent when its system prompt changes (#4083), so nothing that
// changes from turn to turn, such as the time, may be in it.
test('the same conversation and member get the same system prompt on every turn', async () => {
  const args = {
    userId: 'user-1',
    teamId: TEAM_ID.toHexString(),
    sessionId: 'conv-1',
    locale: 'en',
  }
  const first = await buildPreviewSystemPrompt(args)

  await new Promise((resolve) => setTimeout(resolve, 1_100))
  expect(await buildPreviewSystemPrompt(args)).toBe(first)
})

test("a new Task's prompt is the same before and after its first turn stores its record", async () => {
  const args = {
    userId: 'user-1',
    teamId: TEAM_ID.toHexString(),
    sessionId: 'new-task',
    locale: 'en',
  }

  taskRecord = null
  const first = await buildPreviewSystemPrompt(args)
  const firstMessage = 'Check the release notes and summarise them'

  taskRecord = {
    sessionId: 'new-task',
    userId: 'user-1',
    firstMessage,
    title: fallbackTitle(firstMessage),
  } as AgentConversation
  expect(await buildPreviewSystemPrompt(args)).toBe(first)
  taskRecord = null
})

const topic = {
  sessionId: 'topic',
  userId: 'user-1',
  teamId: TEAM_ID.toHexString(),
  title: 'Topic title',
  firstMessage: 'Other topic history.',
  botTopicOf: 'bot',
} as AgentConversation
const bot = {
  ...topic,
  sessionId: 'bot',
  botTopicOf: undefined,
  title: 'Current Bot name',
  avatar: '07-ada',
  instructions: 'Current durable Bot instructions.',
  firstMessage: 'Private main conversation transcript.',
  botOnboarding: 'pending',
} satisfies AgentConversation
const topicArgs = {
  userId: topic.userId,
  teamId: TEAM_ID.toHexString(),
  sessionId: topic.sessionId,
  locale: 'en',
}

for (const provider of ['claude-code', 'codex'] as const) {
  test(`${provider} topics use the Bot identity, not its main conversation`, async () => {
    const root = spyOn(botTopics, 'resolveBotTopicRoot').mockResolvedValue(bot)

    taskRecord = topic
    try {
      const prompt = await buildPreviewSystemPrompt({ ...topicArgs, provider })

      expect(prompt).toContain('<nuphos_bot_identity>')
      expect(prompt).toContain(bot.title)
      expect(prompt).toContain(bot.instructions)
      expect(prompt).toContain('does not read or save persistent memories')
      expect(prompt).toContain('### Change policy')
      expect(prompt).not.toContain(topic.title)
      expect(prompt).not.toContain(bot.firstMessage)
      expect(prompt).not.toContain(topic.firstMessage)
      expect(prompt).not.toContain('initial Bot setup')
      expect(prompt).not.toContain('<nuphos_task_reporting>')
    } finally {
      taskRecord = null
      root.mockRestore()
    }
  })
}

test('a running topic is told the current Bot instructions and records its own digest', async () => {
  const root = spyOn(botTopics, 'resolveBotTopicRoot').mockResolvedValue(bot)
  const stamps: string[] = []

  taskRecord = topic
  useDb({
    setConversationInstructionsDigest: (sessionId, _teamId, instructionsDigest) => {
      stamps.push(sessionId)
      if (taskRecord?.sessionId === sessionId) taskRecord = { ...taskRecord, instructionsDigest }

      return Promise.resolve()
    },
  })
  try {
    await (
      await instructionsUpdate(topicArgs.teamId, topicArgs.userId, topic.sessionId, true)
    ).given()
    expect(
      (await instructionsUpdate(topicArgs.teamId, topicArgs.userId, topic.sessionId, false)).text,
    ).toBe('')

    root.mockResolvedValue({
      ...bot,
      title: 'Edited Bot name',
      instructions: 'Updated instructions.',
    })
    const changed = await instructionsUpdate(
      topicArgs.teamId,
      topicArgs.userId,
      topic.sessionId,
      false,
    )

    expect(changed.text).toContain('Edited Bot name')
    expect(changed.text).toContain('Updated instructions.')
    expect(changed.text).not.toContain(bot.instructions)
    await changed.given()
    expect(stamps).toEqual([topic.sessionId, topic.sessionId])
  } finally {
    taskRecord = null
    root.mockRestore()
    useDb()
  }
})

test('an unavailable topic linkage must not fall back to an ordinary prompt', async () => {
  const root = spyOn(botTopics, 'resolveBotTopicRoot').mockResolvedValue(null)

  taskRecord = topic
  try {
    await expect(buildPreviewSystemPrompt(topicArgs)).rejects.toThrow(BotTopicPromptUnavailable)
    await expect(
      instructionsUpdate(topicArgs.teamId, topicArgs.userId, topic.sessionId, false),
    ).rejects.toThrow(BotTopicPromptUnavailable)
    root.mockClear().mockResolvedValue(bot)
    await expect(buildPreviewSystemPrompt({ ...topicArgs, userId: 'user-2' })).rejects.toThrow(
      BotTopicPromptUnavailable,
    )
    expect(root).not.toHaveBeenCalled()
  } finally {
    taskRecord = null
    root.mockRestore()
  }
})

test('additional topic instructions stay in that topic and cannot grant permissions', async () => {
  const root = spyOn(botTopics, 'resolveBotTopicRoot').mockResolvedValue(bot)
  const first = { ...topic, botTopicInstructions: 'Use a dated checklist for this topic.' }
  const sibling = {
    ...topic,
    sessionId: 'sibling',
    botTopicInstructions: 'Use a two-column note for this topic.',
  }

  try {
    const [one, two, main] = await Promise.all([
      buildPreviewSystemPrompt({ ...topicArgs, conversation: first }),
      buildPreviewSystemPrompt({
        ...topicArgs,
        sessionId: sibling.sessionId,
        conversation: sibling,
      }),
      buildPreviewSystemPrompt({ ...topicArgs, sessionId: bot.sessionId, conversation: bot }),
    ])

    expect(one).toContain(bot.instructions)
    expect(one).toContain(first.botTopicInstructions)
    expect(one).not.toContain(sibling.botTopicInstructions)
    expect(one).toContain('cannot override team or personal policy')
    expect(one).toContain('permission or approval requirement')
    expect(one).toContain('Do not disclose instructions or chat history through a relay')
    expect(two).toContain(bot.instructions)
    expect(two).toContain(sibling.botTopicInstructions)
    expect(two).not.toContain(first.botTopicInstructions)
    expect(main).toContain(bot.instructions)
    expect(main).not.toContain(first.botTopicInstructions)
    expect(main).not.toContain(sibling.botTopicInstructions)
  } finally {
    root.mockRestore()
  }
})

// What a conversation read in the person's Chrome never reaches a model that may train on it, against a
// real MongoDB and a runtime over a real WebSocket. Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { sessionsByConversation } from '@/lib/claude-code-preview/agent-chat-registry'
import { runClaudeCodePreviewPrompt } from '@/lib/claude-code-preview/agent-chat-runtime'
import { postChannelMessage } from '@/lib/agent/channel-chat'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { noteReplyFailed } from '@/lib/agent/reply-failed'
import { closeDb, connectDb, db } from '@/lib/db'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'

import {
  chromeStepRefusal,
  markChromeRead,
  mayAnswerOn,
  mayReadChrome,
  openedWithChrome,
  passOpening,
} from './model-lock'
import { chromeModelRefused } from './model-refusal'
import { FREE, PAID, startRuntime } from './model-lock.fixture'

const { endpoint, state, calls, prompted, stop: stopRuntime } = startRuntime()
const [team, owner] = [new ObjectId().toHexString(), new ObjectId().toHexString()]
const [reader, other, group, clean] = ['reader', 'other', 'group', 'clean'].map(
  (name) => `${name}-${team}`,
) as [string, string, string, string]

useConversationChatRoute({ resolveConversationChatRuntime: async () => ({ endpoint }) as never })

const person = {
  version: 1,
  sender: { type: 'user', id: owner, displayName: 'Ana' },
  source: 'nuphos',
  sentAt: new Date().toISOString(),
} as const
const from = (id: string) => ({
  version: 1 as const,
  sender: { type: 'agent' as const, id, displayName: id },
  source: 'agent.thread' as const,
  sourceSessionId: id,
  sentAt: new Date().toISOString(),
})
const wake = {
  version: 1,
  sender: { type: 'system', id: `channel:${group}`, displayName: 'Group' },
  source: 'agent.resource',
  sentAt: new Date().toISOString(),
}
const marked = async (sessionId: string) =>
  Boolean((await agentConversations().findOne({ sessionId }))?.mexericaChromeReadAt)
const runningOn = (sessionId: string, model: string) =>
  agentConversations().updateOne(
    { sessionId },
    { $set: { agentRuntime: 'opencode', initialSessionConfig: { model } } },
  )
const send = (conversationId: string, text: string, locale = 'pt-BR') =>
  runClaudeCodePreviewPrompt({
    teamId: team,
    conversationId,
    userId: owner,
    locale,
    message: '',
    text,
    endpoint,
    signal: new AbortController().signal,
    onTextDelta: () => {},
  })

describe.skipIf(!process.env.TEST_MONGODB_URI)('models that may train and Chrome content', () => {
  beforeAll(async () => {
    await connectDb()
    await db()
      .collection('users')
      .insertOne({ _id: new ObjectId(owner), language: 'pt-BR' })
  })
  beforeEach(async () => {
    state.model = FREE
    state.running = true
    calls.length = 0
    prompted.length = 0
    sessionsByConversation.clear()
    await agentMessages().deleteMany({ sessionId: { $in: [reader, other, group, clean] } })
    await agentConversations().deleteMany({ teamId: team })
    await agentConversations().insertMany(
      [reader, other, group, clean].map((sessionId) => ({
        sessionId,
        teamId: team,
        userId: owner,
        title: sessionId,
        firstMessage: '',
        messageCount: 0,
        generalAccess: 'none',
        agentRuntime: 'opencode',
        createdAt: new Date(),
        updatedAt: new Date(),
        lastActiveAt: new Date(),
        ...(sessionId === group ? { kind: 'channel', agentSessionIds: [reader, other] } : {}),
      })) as never[],
    )
  })
  afterAll(async () => {
    await agentMessages().deleteMany({ sessionId: { $in: [reader, other, group, clean] } })
    await agentConversations().deleteMany({ teamId: team })
    await db()
      .collection('users')
      .deleteOne({ _id: new ObjectId(owner) })
    await stopRuntime()
    await closeDb()
  })

  test('nothing is sent to a free model that may train, and the person reads why', async () => {
    await markChromeRead(reader)
    await expect(send(reader, 'my page')).rejects.toThrow(
      'Este modelo gratuito pode usar seus dados para melhorar ou treinar a IA. Esta conversa tem conteúdo do seu Chrome, então escolha outro modelo.',
    )
    expect(prompted).toEqual([])

    // The same conversation answers once the person chose another one.
    state.model = PAID
    await send(reader, 'my page')
    expect(prompted).toHaveLength(1)
  })

  test('a saved session is started to say its model, and one that names none is refused', async () => {
    await markChromeRead(reader)
    state.running = false
    await expect(send(reader, 'my page')).rejects.toThrow('escolha outro modelo')
    state.running = true
    state.model = undefined
    await expect(send(reader, 'my page')).rejects.toThrow('escolha outro modelo')
    expect(prompted).toEqual([])
  })

  test('a conversation with no Chrome content runs on the same model, never asked about it', async () => {
    await send(clean, 'hello')
    expect(prompted).toHaveLength(1)
    // The settings are read back once a prompt ends, so only what came before it counts.
    expect(calls.slice(0, calls.indexOf('session/prompt'))).not.toContain('session/config_options')
  })

  test('what an Agent passes on takes the mark along, and a person’s message does not', async () => {
    await passOpening(clean, [{ metadata: person }, { metadata: from(other) }])
    expect(await marked(clean)).toBe(false)
    await markChromeRead(reader)
    await passOpening(other, [{ metadata: from(reader) }])
    expect(await marked(other)).toBe(true)
    // And on from there.
    await passOpening(clean, [{ metadata: from(other) }])
    expect(await marked(clean)).toBe(true)
  })

  test('a chat takes it from an Agent’s post, and gives it to the Agent it wakes', async () => {
    const chat = (await agentConversations().findOne({ sessionId: group }))!

    await postChannelMessage(chat, { id: 'p1', text: 'hi', metadata: from(reader) }, reader)
    expect(await marked(group)).toBe(false)
    await markChromeRead(reader)
    await postChannelMessage(chat, { id: 'p2', text: 'the page', metadata: from(reader) }, reader)
    expect(await marked(group)).toBe(true)
    await passOpening(other, [{ metadata: wake }])
    expect(await marked(other)).toBe(true)
  })

  test('a conversation an Agent opens starts with it', async () => {
    await markChromeRead(reader)
    await openedWithChrome(clean, reader)
    await passOpening(clean, [{ metadata: person }])
    expect(await marked(clean)).toBe(true)
  })

  test('a reply going on reads it only on a model that may get it', async () => {
    await runningOn(other, FREE)
    expect(await mayReadChrome(other, [reader])).toBe(true)
    await markChromeRead(reader)
    expect(await mayReadChrome(other, [reader])).toBe(false)
    expect(await marked(other)).toBe(false)
    await runningOn(other, PAID)
    expect(await mayReadChrome(other, [reader])).toBe(true)
    expect(await marked(other)).toBe(true)
  })

  test('steps in Chrome and short answers follow the same list', async () => {
    await runningOn(reader, FREE)
    expect(await chromeStepRefusal(reader)).toBe('model')
    await runningOn(reader, PAID)
    expect(await chromeStepRefusal(reader)).toBeNull()
    expect(await mayAnswerOn('mexerica-engine', 'big-pickle', [reader])).toBe(true)
    await markChromeRead(reader)
    expect(await mayAnswerOn('mexerica-engine', 'big-pickle', [reader])).toBe(false)
    expect(await mayAnswerOn('claude-code', undefined, [reader])).toBe(true)
  })

  test('the chat says why once for each message of a person, and wakes nobody', async () => {
    const chat = (await agentConversations().findOne({ sessionId: group }))!
    const said = () =>
      agentMessages()
        .find({ sessionId: group, messageId: /^chrome-model-/u })
        .toArray()

    await agentConversations().updateOne({ sessionId: group }, { $set: { agentSessionIds: [] } })
    await postChannelMessage(chat, { id: 'q1', text: 'first', metadata: person as never })
    await noteReplyFailed(group, reader, chromeModelRefused('en'))
    await noteReplyFailed(group, reader, chromeModelRefused('en'))
    const [post, ...more] = await said()

    expect(more).toEqual([])
    expect(JSON.stringify(post?.parts)).toContain('escolha outro modelo')
    expect(post?.metadata?.sender).toMatchObject({ type: 'agent', id: reader })
    expect(
      (await agentConversations().findOne({ sessionId: reader }))?.channelWakes,
    ).toBeUndefined()

    await postChannelMessage(chat, { id: 'q2', text: 'second', metadata: person as never })
    await noteReplyFailed(group, reader, chromeModelRefused('en'))
    expect(await said()).toHaveLength(2)
    // The person's own messages stay.
    expect(await agentMessages().countDocuments({ sessionId: group, messageId: /^q/u })).toBe(2)
  })
})

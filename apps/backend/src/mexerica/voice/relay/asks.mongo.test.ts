// Everything the Bot may wait on the person for, as a call finds it and answers it: real cards in a
// real MongoDB. The routes are the app's own; here they only record what was asked of them, and each
// has to be one the server really has. Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import {
  listPendingPreviewWaits,
  readPreviewRequest,
  registerPreviewWait,
} from '@/lib/claude-code-preview/decision-waiter'
import { closeDb, connectDb } from '@/lib/db'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'
import { mongoDeviceAppCardStore } from '@/mexerica/device-apps/cards'
import { defaultElicitationStore } from '@/mexerica/mcp-extras/elicitation-store'
import { pluginPlans } from '@/mexerica/plugins/store'
import access from '@/routes/route-access.json'

import { asksOf } from './asks'
import { rememberCardWords } from './card-words'

const OWNER = new ObjectId().toHexString()
const TEAM = new ObjectId().toHexString()
const BOT = new ObjectId().toHexString()
const soon = () => new Date(Date.now() + 60_000)
const yes = { verdict: 'yes', words: 'sim' } as const
const no = { verdict: 'no', words: 'não' } as const
const other = (words: string) => ({ verdict: 'other', words }) as const

/** Whether the server has this POST route, whatever its parameters are called. */
const served = (path: string) => {
  const parts = path.split('?')[0]!.split('/')

  return Object.keys(access).some((route) => {
    const [method, pattern = ''] = route.split(' ')
    const names = pattern.split('/')

    return (
      method === 'POST' &&
      names.length === parts.length &&
      names.every((name, i) => name.startsWith(':') || name === parts[i])
    )
  })
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('what waits on the person in a call', () => {
  useFakeRuntimeRequests()
  const posts: { path: string; body: Record<string, unknown> }[] = []
  const call = (userId = OWNER) =>
    asksOf(
      { userId, sessionId: BOT, teamId: TEAM },
      (path, body) => {
        posts.push({ path, body: body as Record<string, unknown> })

        return Promise.resolve(true)
      },
      new Date(0),
    )
  const ask = (title: string) =>
    call()
      .asks()
      .then((all) => all.find((one) => one.title.includes(title)))
  const answer = async (title: string, said: Parameters<ReturnType<typeof call>['answer']>[1]) => {
    posts.length = 0

    return call().answer((await ask(title))?.key ?? '', said)
  }
  const question = (fields: object) =>
    agentConversations().updateOne({ sessionId: BOT }, {
      $set: { inputRequests: [{ id: 'q-1', status: 'open', askedAt: new Date(), ...fields }] },
    } as never)

  beforeAll(async () => {
    await connectDb()
    await agentConversations().insertOne({
      sessionId: BOT,
      userId: OWNER,
      teamId: TEAM,
      title: 'Bot',
      avatar: 'bot',
      firstMessage: '',
      messageCount: 0,
      createdAt: new Date(),
      lastActiveAt: new Date(),
    } as never)
  })
  afterAll(async () => {
    await agentConversations().deleteMany({ teamId: TEAM })
    await pluginPlans().deleteMany({ teamId: TEAM } as never)
    await closeDb()
  })

  test('a tool’s permission is asked by its title, and the yes or no decides that wait alone', async () => {
    for (const [said, decision] of [
      [yes, 'approved'],
      [no, 'rejected'],
    ] as const) {
      const wait = await registerPreviewWait({
        userId: OWNER,
        sessionId: BOT,
        kind: 'agent-permission',
        ref: `call-${decision}`,
        toolCall: { title: 'Delete notes.txt', input: { command: 'rm notes.txt' } },
      })

      expect(await answer('Delete notes', other('talvez'))).toBe('unclear')
      expect(await listPendingPreviewWaits(OWNER, BOT)).toHaveLength(1)
      const key = (await ask('Delete notes'))?.key ?? ''

      expect(await call().answer(key, said)).toBe('taken')
      expect((await readPreviewRequest(wait)).decision?.payload).toEqual({ decision })
      // Answered once: the same yes again finds nothing.
      expect(await call().answer(key, yes)).toBe('changed')
    }
  })

  test('nothing of it is another person’s to hear or answer', async () => {
    const wait = await registerPreviewWait({
      userId: OWNER,
      sessionId: BOT,
      kind: 'agent-permission',
      ref: 'call-private',
      toolCall: { title: 'Publish the page' },
    })
    const key = (await ask('Publish'))?.key ?? ''
    const stranger = call(new ObjectId().toHexString())

    expect(await stranger.asks()).toEqual([])
    expect(await stranger.answer(key, yes)).toBe('changed')
    expect((await readPreviewRequest(wait)).decision).toBeNull()
    expect(await call().answer(key, no)).toBe('taken')
  })

  test('a question goes with its choices, and takes a yes, a no or the person’s words', async () => {
    await question({
      category: 'approval',
      question: 'Publico agora?',
      options: ['Publicar', 'Esperar'],
    })
    expect(await ask('Publico')).toMatchObject({ kind: 'open', choices: ['Publicar', 'Esperar'] })
    for (const said of [yes, no, other('espera até amanhã')]) {
      expect(await answer('Publico', said)).toBe('taken')
      expect(posts).toEqual([
        {
          path: `/agent/conversations/${BOT}/decisions/q-1/answer`,
          body: { text: said.words },
        },
      ])
      expect(served(posts[0]!.path)).toBe(true)
    }
    // One that changed since it was read is not the one the person answered.
    const key = (await ask('Publico'))?.key ?? ''

    await question({
      category: 'approval',
      question: 'Publico agora?',
      options: ['Sim'],
      revision: 1,
    })
    expect(await call().answer(key, yes)).toBe('changed')
  })

  test('a change of permission or limit is approved or refused through its own card', async () => {
    const proposalId = new ObjectId().toHexString()

    await question({
      category: 'preference',
      question: 'Aumento o limite para 50?',
      mexericaSettings: { proposalId },
    })
    for (const [said, what] of [
      [yes, 'approve'],
      [no, 'refuse'],
    ] as const) {
      expect(await answer('limite', said)).toBe('taken')
      expect(posts[0]).toEqual({
        path: `/mexerica-settings/proposals/${proposalId}/${what}`,
        body: { sessionId: BOT, requestId: 'q-1' },
      })
      expect(served(posts[0]!.path)).toBe(true)
    }
    expect(await answer('limite', other('talvez'))).toBe('unclear')
    expect(posts).toEqual([])
  })

  test('a password or an account’s sign-in is only told: no words answer it', async () => {
    for (const fields of [
      { category: 'credential', secretName: 'BANK' },
      { category: 'credential', fields: [{ name: 'password' }] },
      { category: 'integration', providers: ['notion'] },
    ]) {
      await question({ question: 'Preciso do acesso', ...fields })
      expect(await ask('Preciso')).toMatchObject({ kind: 'screen' })
      expect(await answer('Preciso', other('minha senha é 1234'))).toBe('changed')
      expect(posts).toEqual([])
    }
    await question({ category: 'preference', question: 'done' })
  })

  test('an action in an app of a device is read by what its card shows', async () => {
    const id = crypto.randomUUID()

    await mongoDeviceAppCardStore().create({
      _id: id,
      userId: OWNER,
      teamId: TEAM,
      botId: BOT,
      deviceId: 'mac',
      status: 'open',
      createdAt: new Date(),
      expiresAt: soon(),
    })
    rememberCardWords(id, 'delete_event "Dentista" in calendar on MacBook')
    expect(await answer('Dentista', yes)).toBe('taken')
    expect(posts).toEqual([
      { path: `/agent/mexerica-device-apps/cards/${id}/decision`, body: { decision: 'approve' } },
    ])
    await mongoDeviceAppCardStore().decide(id, OWNER, false, new Date())
    expect(await ask('Dentista')).toBeUndefined()
  })

  test('a connected service’s small form takes a yes, a no or one choice', async () => {
    const form = (fields: object[]) =>
      defaultElicitationStore.create({
        teamId: TEAM,
        sessionId: BOT,
        actorUserId: OWNER,
        serverId: 's1',
        serverName: 'Loja',
        mode: 'form',
        message: 'Confirma a compra?',
        fields,
      } as never)
    const record = await form([])

    expect(await answer('compra', yes)).toBe('taken')
    expect(posts[0]).toMatchObject({
      path: `/agent/conversations/${BOT}/mcp-elicitations/${record._id}/respond`,
      body: { action: 'accept', content: {} },
    })
    expect(served(posts[0]!.path)).toBe(true)
    expect(await answer('compra', no)).toBe('taken')
    expect(posts[0]?.body.action).toBe('decline')
    expect(await answer('compra', other('talvez'))).toBe('unclear')
  })

  test('work for a connected service is confirmed or cancelled by its own plan', async () => {
    expect(served(`/mexerica-plugins/${TEAM}`)).toBe(true)
    expect(served(`/agent/conversations/${BOT}/gmail-reviews/r1/decision?provenanceFooter=1`)).toBe(
      true,
    )
  })

  test('what already waited when the call opened is not brought up', async () => {
    await question({ category: 'preference', question: 'De ontem?', askedAt: new Date(0) })
    const now = asksOf({ userId: OWNER, sessionId: BOT, teamId: TEAM }, () => Promise.resolve(true))

    expect((await now.asks()).map(({ title }) => title)).not.toContain('De ontem?')
  })
})

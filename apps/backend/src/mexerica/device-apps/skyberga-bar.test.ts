// Skyberga's own chat in device apps: the person says yes on the bar of that computer, once for each
// app and each time something there changes.
import { expect, test } from 'bun:test'

import { searchBudget } from './search-budget'
import { askOnBar, skybergaBar } from './skyberga-bar'
import { memoryGrantStore } from './test-doubles'
import { runDeviceApp } from './tools'

import type { BarAnswer, BarQuestion } from './skyberga-bar'
import type { DeviceAppToolDeps } from './tools'
import type { DeviceAppCall } from './transport'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const ctx = (turnKey = 'turn-1', sessionId = 'sky'): PreviewToolContext => ({
  userId: 'ana',
  teamId: 'team-1',
  sessionId,
  turnKey,
  turnOrigin: 'user',
  skybergaChat: true,
  locale: 'pt-BR',
})
const CREATE = { app: 'reminders', operation: 'create_reminder', arguments: { title: 'Luz' } }
const READ = { app: 'reminders', operation: 'list_reminders' }
const CHANGE = (operation: string) => ({
  app: 'reminders',
  operation,
  arguments: { id: 'r1', expected: { title: 'Pagar a luz' } },
})
const mac = (deviceId: string) => ({ deviceId, label: deviceId, platform: 'macos' as const })

function world(answers: BarAnswer[]) {
  const calls: DeviceAppCall[] = []
  const asked: { deviceId: string; question: BarQuestion }[] = []
  const grants = memoryGrantStore()
  const deps: DeviceAppToolDeps = {
    enabled: () => true,
    ready: [
      { app: 'reminders', platforms: ['macos', 'ios'], write: true },
      { app: 'contacts', platforms: ['macos', 'ios'], write: false },
    ],
    hosts: () => Promise.resolve([mac('office'), mac('this-mac')]),
    grants,
    liveTurn: ({ turnKey = '', sessionId }) =>
      Promise.resolve({
        userId: 'ana',
        teamId: 'team-1',
        sessionId,
        turnKey,
        jti: 'token',
        mintedAt: 1,
        messageId: 'm1',
      }),
    asked: () => Promise.resolve(''),
    member: () => Promise.resolve(true),
    approve: () => Promise.reject(new Error('no card is ever shown in this chat')),
    transport: {
      call: (_target, call) => {
        calls.push(call)

        return Promise.resolve({ ok: true, data: {} })
      },
    },
    searches: searchBudget(),
    bar: {
      ...skybergaBar(),
      chat: () => Promise.resolve({ userId: 'ana', teamId: 'team-1', deviceId: 'this-mac' }),
      acts: () => Promise.resolve(true),
      ask: (_ctx, deviceId, question) => {
        asked.push({ deviceId, question })

        return Promise.resolve(answers.shift() ?? 'unavailable')
      },
    },
  }
  const run = async (raw: Record<string, unknown>, context = ctx()) =>
    (await runDeviceApp(context, raw, deps)).isError !== true

  return { run, calls, asked, grants, deps }
}

test('the first use asks on its own computer, and a yes holds from then on', async () => {
  const { run, calls, asked, grants } = world(['yes'])

  expect(await run(CREATE)).toBe(true)
  expect(await run(READ, ctx('turn-2'))).toBe(true)
  expect(asked).toEqual([{ deviceId: 'this-mac', question: { ask: 'access', app: 'reminders' } }])
  expect(calls.map(({ op }) => op)).toEqual(['create_reminder', 'list_reminders'])
  expect(grants.rows).toMatchObject([
    { botId: 'sky', deviceId: 'this-mac', app: 'reminders', access: 'readWrite' },
  ])
})

test('not now reads and creates nothing, and is not asked again in that request', async () => {
  for (const answer of ['no', 'unavailable'] as const) {
    const { run, calls, asked, grants } = world([answer, 'yes'])

    expect(await run(CREATE)).toBe(false)
    expect(await run(READ)).toBe(false)
    expect(asked).toHaveLength(1)
    expect(calls).toEqual([])
    expect(grants.rows).toEqual([])
    expect(await run(CREATE, ctx('turn-2'))).toBe(true)
    expect(asked).toHaveLength(2)
  }
})

test('access taken away stops the next use, until the person says yes again', async () => {
  const { run, calls, asked, grants } = world(['yes', 'no'])

  await run(CREATE)
  await grants.set(grants.rows[0]!, null)
  expect(await run(CREATE, ctx('turn-2'))).toBe(false)
  expect(calls).toHaveLength(1)
  expect(asked).toHaveLength(2)
})

test('only to read, set in the app, is not raised by a question', async () => {
  const { run, calls, asked, grants } = world(['yes'])

  await run(READ)
  await grants.set(grants.rows[0]!, 'read')
  expect(await run(CREATE)).toBe(false)
  expect(asked).toHaveLength(1)
  expect(calls).toHaveLength(1)
})

test('a change and a removal ask each time, by the title', async () => {
  const { run, calls, asked } = world(['yes', 'yes', 'no', 'yes', 'unavailable'])

  await run(READ)
  expect(await run(CHANGE('update_reminder'))).toBe(true)
  expect(await run(CHANGE('update_reminder'))).toBe(false)
  expect(await run(CHANGE('delete_reminder'))).toBe(true)
  expect(await run(CHANGE('delete_reminder'))).toBe(false)
  expect(asked.slice(1).map(({ question }) => question)).toEqual(
    ['change', 'change', 'delete', 'delete'].map((ask) => ({
      ask: ask as 'change',
      app: 'reminders',
      title: 'Pagar a luz',
    })),
  )
  expect(calls.map(({ op }) => op)).toEqual([
    'list_reminders',
    'update_reminder',
    'delete_reminder',
  ])
})

test('a change that does not say what it changes is not asked', async () => {
  const { run, calls, asked } = world(['yes', 'yes'])

  await run(READ)
  expect(await run({ ...CHANGE('update_reminder'), arguments: { id: 'r1' } })).toBe(false)
  expect(asked).toHaveLength(1)
  expect(calls).toHaveLength(1)
})

test('another computer and the other apps stay out of this chat', async () => {
  const { run, calls, asked, deps } = world(['yes', 'yes'])

  expect(await run({ ...READ, device: 'office' })).toBe(false)
  expect(await run({ app: 'contacts', operation: 'search_contacts' })).toBe(false)
  deps.bar.chat = () => Promise.resolve(null)
  expect(await run(READ)).toBe(false)
  expect(asked).toEqual([])
  expect(calls).toEqual([])
})

test('while it is paused, closed or only showing, an access given before runs nothing', async () => {
  const { run, calls, asked, deps } = world(['yes', 'yes'])

  expect(await run(CREATE)).toBe(true)
  deps.bar.acts = () => Promise.resolve(false)
  expect(await run(CREATE, ctx('turn-2'))).toBe(false)
  expect(await run(READ, ctx('turn-2'))).toBe(false)
  expect(calls).toHaveLength(1)
  expect(asked).toHaveLength(1)
})

test('only a plain yes from a computer that knows the question is a yes', async () => {
  const grant = {
    sessionId: 'session',
    userId: 'ana',
    deviceId: 'this-mac',
    conversationId: 'sky',
    mode: 'act',
    generation: 1,
  }
  const owner = { userId: 'ana', deviceId: 'this-mac', conversationId: 'sky' }
  const ask = (status: unknown, answer: unknown) =>
    askOnBar(ctx(), 'this-mac', { ask: 'access', app: 'notes' }, () =>
      Promise.resolve({
        owner,
        request: (op: string) => Promise.resolve(op === 'status' ? status : answer),
      }),
    )

  expect(await ask({ grant, appQuestion: true }, 'yes')).toBe('yes')
  expect(await ask({ grant, appQuestion: true }, 'no')).toBe('no')
  expect(await ask({ grant }, 'yes')).toBe('unavailable')
  expect(await ask(null, 'yes')).toBe('unavailable')
  expect(await ask({ grant, appQuestion: true }, 'go')).toBe('unavailable')
  expect(
    await askOnBar(ctx(), 'this-mac', { ask: 'access', app: 'notes' }, () =>
      Promise.reject(new Error('offline')),
    ),
  ).toBe('unavailable')
})

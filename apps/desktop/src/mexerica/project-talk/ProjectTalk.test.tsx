import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
}
Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.navigator })
dom.localStorage.setItem('nuphos.locale', 'en')
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const { createRoot } = await import('react-dom/client')

const PROJECT = '11111111-1111-1111-1111-111111111111'
const asked: { kind: string; agentIds?: string[]; messageId?: string }[] = []
const at = '2026-12-30T12:00:00.000Z'
let answer: Record<string, unknown> = {}
let chosen = 0

Object.assign(dom, {
  api: {
    mexericaProjects: async (_team: string, op: { kind: string }) => {
      if (op.kind === 'projectTalk') return { ok: true, value: answer }
      asked.push(op)

      return { ok: true, value: null }
    },
  },
})

mock.module('../../hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ id: 'me', name: 'Marina' }),
}))
const access = { ...(await import('../../lib/bindingAccess')) }

mock.module('../../lib/bindingAccess', () => ({
  ...access,
  useTeamMembers: () => [
    { id: 'me', name: 'Marina' },
    { id: 'caio', name: 'Caio Lemos' },
  ],
}))
mock.module('../voice/blocks/use-own-bots', () => ({
  useOwnBots: () => [{ sessionId: 'lia', title: 'Lia' }],
}))

const { ProjectTalk } = await import('./ProjectTalk')

const project = {
  id: PROJECT,
  name: 'Street fair',
  visibility: 'team',
  createdBy: 'me',
  memberIds: [],
} as never

const settle = () => act(() => new Promise((done) => setTimeout(done, 20)))

async function open(talk: Record<string, unknown>, team: string) {
  answer = talk
  asked.length = 0
  document.body.innerHTML = ''
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)

  await act(async () =>
    root.render(
      createElement(ProjectTalk, {
        teamId: team,
        project,
        onBack: () => {},
        onTasks: () => {},
        onSettings: () => {},
        onChooseAi: () => chosen++,
      }),
    ),
  )
  await settle()

  return host
}

const button = (name: string) =>
  [...document.querySelectorAll('button')].find(
    (one) => (one.getAttribute('aria-label') ?? one.textContent) === name,
  )!

async function write(text: string) {
  const box = document.querySelector('textarea')!
  const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box) as object, 'value')!.set!

  await act(async () => {
    set.call(box, text)
    box.setSelectionRange(text.length, text.length)
    box.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
}
const press = (name: string) =>
  act(async () => {
    button(name).click()
    await new Promise((done) => setTimeout(done, 20))
  })

const message = (id: string, more: Record<string, unknown>) => ({
  id,
  userId: 'caio',
  name: 'Caio Lemos',
  createdAt: at,
  ...more,
})

test('people and Agents are named, with whose AI answered, and no outside image loads', async () => {
  const host = await open(
    {
      messages: [
        message('a', { text: '@Lia how much?' }),
        message('b', {
          agentId: 'x',
          agentName: 'Lia',
          text: 'R$ 2,880 ![chart](https://example.com/p.png)',
        }),
      ],
      joined: [{ at, name: 'Rita Nunes' }],
      opened: at,
      guidance: { at, what: 'instructions', by: { name: 'Marina' } },
    },
    't1',
  )

  assert.match(host.textContent ?? '', /Caio Lemos/u)
  assert.match(host.textContent ?? '', /Lia on Caio’s AI/u)
  assert.match(host.textContent ?? '', /Rita Nunes joined and can read the whole conversation\./u)
  assert.match(host.textContent ?? '', /Marina changed the project’s Instructions on /u)
  assert.match(host.textContent ?? '', /The whole team can now read the whole conversation\./u)
  assert.match(host.textContent ?? '', /Who answers: Agent of the project, on your AI/u)
  assert.equal(host.querySelectorAll('img[src^="https://example.com"]').length, 0)
})

test('nobody cited asks the project’s Agent alone', async () => {
  await open({ messages: [] }, 't2')
  await write('How many are confirmed?')
  await press('Send')

  assert.deepEqual(asked[0]?.agentIds, ['project'])
})

test('the first time an Agent of yours is cited, sending is confirmed', async () => {
  await open({ messages: [], cited: [] }, 't3')
  await write('@Lia how much?')
  await press('Send')

  assert.equal(asked.length, 0)
  assert.match(document.body.textContent ?? '', /Lia will answer for the whole team/u)
  await press('Got it, send')
  assert.deepEqual(asked[0]?.agentIds, ['lia'])
})

test('an Agent already cited here is sent at once', async () => {
  await open({ messages: [], cited: ['lia'] }, 't4')
  await write('@Lia again')
  await press('Send')

  assert.deepEqual(asked[0]?.agentIds, ['lia'])
})

test('a computer that was off is asked again with the same message', async () => {
  const host = await open(
    {
      messages: [message('m1', { userId: 'me', name: 'Marina', text: 'Go' })],
      runs: [{ messageId: 'm1', agentId: 'project', state: 'no_computer' }],
    },
    't5',
  )

  assert.match(host.textContent ?? '', /Nobody answered: your computer is off\./u)
  await press('Ask again')
  assert.deepEqual([asked[0]?.messageId, asked[0]?.agentIds], ['m1', ['project']])
})

test('with no AI to use, the person is sent to choose one; a failure only says so', async () => {
  const host = await open(
    {
      messages: [message('m1', { userId: 'me', name: 'Marina', text: 'Go' })],
      runs: [
        { messageId: 'm1', agentId: 'project', state: 'no_ai' },
        { messageId: 'm1', agentId: 'lia', state: 'failed' },
      ],
    },
    't6',
  )

  await press('Choose AI')
  assert.equal(chosen, 1)
  assert.match(host.textContent ?? '', /Lia could not answer/u)
})

test('an answer loads no picture from outside, shown or pointed at', async () => {
  const text = 'R$ 2,880 ![chart](https://example.com/p.png) [photo](https://example.com/q.png)'
  const host = await open(
    {
      messages: [message('b', { agentId: 'x', agentName: 'Lia', text })],
      runs: [],
      joined: [],
    },
    't-images',
  )
  const answered = host.querySelector('.message-response')!

  await act(async () => {
    for (const link of answered.querySelectorAll('a'))
      link.dispatchEvent(new dom.MouseEvent('mouseover', { bubbles: true }) as unknown as Event)
    await new Promise((done) => setTimeout(done, 600))
  })
  assert.equal(document.querySelectorAll('img[src*="example.com"]').length, 0)
  assert.equal(answered.querySelectorAll('a[href*="example.com"]').length, 2)
})

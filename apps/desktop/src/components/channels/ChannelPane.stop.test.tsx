import assert from 'node:assert/strict'

import { QueryClientProvider } from '@tanstack/react-query'
import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { RuntimeExecution } from '../../lib/runtimeExecution'
import type { UserInfo } from '../../types'
import type { Composer } from '../agent/panel/Composer'
import type { ComponentProps } from 'react'

type ComposerProps = ComponentProps<typeof Composer>

const frames: ComposerProps[] = []

mock.module('../agent/panel/Composer', () => ({
  Composer: (props: ComposerProps) => {
    frames.push(props)

    return null
  },
}))

const dom = new Window()
const neverResponds = () =>
  new Promise<never>(() => {
    /* Unrelated API calls stay pending. */
  })
const stops: unknown[][] = []
const api = new Proxy(
  {},
  {
    get:
      (_target, key) =>
      (...args: unknown[]) => {
        if (key === 'agentCancelRuntime') {
          stops.push(args)

          return Promise.resolve({ ok: true, status: 'requested' })
        }
        if (key === 'agentListTriggers') return Promise.resolve([])

        return neverResponds()
      },
  },
)

Object.assign(dom, { api })
Object.defineProperty(dom.HTMLElement.prototype, 'offsetWidth', { get: () => 1200 })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  CustomEvent: dom.CustomEvent,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { queryClient } = await import('../../lib/query/client')
const { queryKeys } = await import('../../lib/query/keys')
const { publishRuntimeStates } = await import('../../lib/agentRuntimeStates')
const { ChannelPane } = await import('./ChannelPane')
const { createRoot } = await import('react-dom/client')

const working = (channelId: string, cancel = true): RuntimeExecution => ({
  schemaVersion: 2,
  state: 'active',
  channelIds: [channelId],
  actions: { send: false, cancel, steer: false },
})

async function composerOf(channelId: string, state: RuntimeExecution, owner = 'me') {
  queryClient.setQueryData(queryKeys.channel('team', channelId), {
    detail: {
      sessionId: channelId,
      kind: 'channel',
      title: 'Ada',
      isOwner: true,
      faces: [{ id: 'ada', name: 'Ada', agent: {} }],
      messages: [],
    },
    agents: [{ sessionId: 'ada', title: 'Ada', ownerId: owner }],
    revision: '1',
  })
  publishRuntimeStates([['ada', state]])
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(ChannelPane, {
          teamId: 'team',
          channelId,
          user: { id: 'me', name: 'Me' } as UserInfo,
          dockOpen: false,
          onOpenSession: () => {},
        }),
      ),
    ),
  )
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
  const composer = frames.at(-1)

  await act(() => root.unmount())

  return composer
}

test('the owner stops their Agent from its chat while it works there', async () => {
  const composer = await composerOf('chat-1', working('chat-1'))

  assert.equal(composer?.canStop, true)
  composer?.onStop()
  assert.deepEqual(stops, [['ada', 'team']])
})

test('no Stop when the Agent rests, works elsewhere, cannot stop or is not theirs', async () => {
  assert.equal((await composerOf('chat-2', { state: 'idle' }))?.canStop, false)
  assert.equal((await composerOf('chat-3', working('other')))?.canStop, false)
  assert.equal((await composerOf('chat-4', working('chat-4', false)))?.canStop, false)
  assert.equal((await composerOf('chat-5', working('chat-5'), 'someone'))?.canStop, false)
})

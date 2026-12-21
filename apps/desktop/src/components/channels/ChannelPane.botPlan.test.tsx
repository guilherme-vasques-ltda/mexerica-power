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
const planReads: unknown[][] = []
// What the server answers to the checklist read, by chat; an error for the chat a test lists here.
const plans = new Map<string, unknown>()
const oldServer = new Set<string>()
const api = new Proxy(
  {},
  {
    get:
      (_target, key) =>
      (...args: unknown[]) => {
        if (key === 'agentGetBotChatPlan') {
          planReads.push(args)
          if (oldServer.has(args[0] as string)) return Promise.reject(new Error('404'))

          return Promise.resolve(plans.get(args[0] as string) ?? { plan: null })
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

const STEPS = [
  { content: 'Ler o contrato', status: 'completed' },
  { content: 'Escrever o resumo', status: 'in_progress' },
]
const SENT = '2026-01-01T00:00:00.000Z'
const face = { id: 'ada', name: 'Ada', agent: {} }
const running = (channelId: string): RuntimeExecution => ({
  state: 'active',
  channelIds: [channelId],
})
const resting: RuntimeExecution = { state: 'idle' }

function load(channelId: string, fields: { group?: true; owner?: string; faces?: unknown[] } = {}) {
  queryClient.setQueryData(queryKeys.channel('team', channelId), {
    detail: {
      sessionId: channelId,
      kind: 'channel',
      title: 'Ada',
      isOwner: true,
      ...(fields.group ? { group: true } : {}),
      faces: fields.faces ?? [face],
      messages: [
        {
          id: 'post-bot',
          role: 'user',
          parts: [{ type: 'text', text: 'Pronto, resumo feito.' }],
          createdAt: SENT,
          metadata: {
            version: 1,
            sender: { type: 'agent', id: 'ada', displayName: 'Ada' },
            source: 'agent.thread',
            sourceSessionId: 'ada',
            sentAt: SENT,
          },
        },
      ],
    },
    agents: [{ sessionId: 'ada', title: 'Ada', ownerId: fields.owner ?? 'me' }],
    revision: '1',
  })
}

async function open(channelId: string) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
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

  return {
    container,
    close: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}

// What the composer shows above itself, drawn on its own.
async function aboveComposer() {
  const host = dom.document.createElement('div')
  const root = createRoot(host as unknown as HTMLElement)

  await act(() => root.render(frames.at(-1)?.aboveStatus))
  const text = host.textContent ?? ''

  await act(() => root.unmount())

  return text
}

test("the owner's 1:1 shows the Bot's live checklist above the composer", async () => {
  load('live-1')
  plans.set('live-1', { plan: { state: 'live', items: STEPS } })
  publishRuntimeStates([['ada', running('live-1')]])
  const view = await open('live-1')

  assert.deepEqual(planReads[0], ['live-1', 'team'])
  assert.match(await aboveComposer(), /Step 2 of 2/)
  await view.close()
})

test('a finished turn puts the checklist under the Bot post the server named', async () => {
  load('ended-1')
  plans.set('ended-1', { plan: { state: 'ended', items: STEPS, after: 'post-bot' } })
  publishRuntimeStates([['ada', resting]])
  const view = await open('ended-1')

  assert.match(view.container.textContent ?? '', /1 of 2 steps done/)
  assert.doesNotMatch(await aboveComposer(), /Step \d/)
  await view.close()
})

test('a checklist for a post that is not in the chat, or for the other turn state, shows nothing', async () => {
  load('mismatch-1')
  plans.set('mismatch-1', { plan: { state: 'ended', items: STEPS, after: 'post-unknown' } })
  publishRuntimeStates([['ada', resting]])
  const view = await open('mismatch-1')

  assert.doesNotMatch(view.container.textContent ?? '', /steps done|steps planned/)
  await view.close()
  load('mismatch-2')
  plans.set('mismatch-2', { plan: { state: 'live', items: STEPS } })
  const stale = await open('mismatch-2')

  assert.doesNotMatch(await aboveComposer(), /Step \d/)
  assert.doesNotMatch(stale.container.textContent ?? '', /steps done|steps planned/)
  await stale.close()
})

test('a read that is refused drops the last checklist at once', async () => {
  load('denied-1')
  plans.set('denied-1', { plan: { state: 'live', items: STEPS } })
  publishRuntimeStates([['ada', running('denied-1')]])
  const view = await open('denied-1')

  assert.match(await aboveComposer(), /Step 2 of 2/)
  oldServer.add('denied-1')
  await act(() =>
    queryClient.invalidateQueries({ queryKey: queryKeys.botChatPlan('team', 'denied-1') }),
  )
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
  assert.doesNotMatch(await aboveComposer(), /Step \d/)
  await view.close()
})

test('a refused read also takes the footer of a finished turn off the chat', async () => {
  load('denied-2')
  plans.set('denied-2', { plan: { state: 'ended', items: STEPS, after: 'post-bot' } })
  publishRuntimeStates([['ada', resting]])
  const view = await open('denied-2')

  assert.match(view.container.textContent ?? '', /1 of 2 steps done/)
  oldServer.add('denied-2')
  await act(() =>
    queryClient.invalidateQueries({ queryKey: queryKeys.botChatPlan('team', 'denied-2') }),
  )
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
  assert.doesNotMatch(view.container.textContent ?? '', /steps done|steps planned/)
  await view.close()
})

test('the checklist of one chat is not shown in another', async () => {
  load('first-1')
  load('second-1')
  plans.set('first-1', { plan: { state: 'live', items: STEPS } })
  plans.set('second-1', { plan: null })
  publishRuntimeStates([['ada', running('first-1')]])
  const first = await open('first-1')

  assert.match(await aboveComposer(), /Step 2 of 2/)
  await first.close()
  publishRuntimeStates([['ada', running('second-1')]])
  const second = await open('second-1')

  assert.doesNotMatch(await aboveComposer(), /Step \d/)
  await second.close()
})

test('a new turn takes the footer of the last one off at once', async () => {
  load('turns-1')
  plans.set('turns-1', { plan: { state: 'ended', items: STEPS, after: 'post-bot' } })
  publishRuntimeStates([['ada', resting]])
  const view = await open('turns-1')

  assert.match(view.container.textContent ?? '', /1 of 2 steps done/)
  plans.set('turns-1', { plan: null })
  await act(async () => publishRuntimeStates([['ada', running('turns-1')]]))
  assert.doesNotMatch(view.container.textContent ?? '', /steps done|steps planned/)
  await view.close()
})

test('a group chat and a Bot of someone else never ask for a checklist', async () => {
  const before = planReads.length

  load('group-1', { group: true, faces: [face, { id: 'bia', name: 'Bia', agent: {} }] })
  load('guest-1', { owner: 'someone' })
  plans.set('group-1', { plan: { state: 'live', items: STEPS } })
  plans.set('guest-1', { plan: { state: 'live', items: STEPS } })
  publishRuntimeStates([['ada', running('group-1')]])
  for (const channelId of ['group-1', 'guest-1']) {
    const view = await open(channelId)

    assert.doesNotMatch(await aboveComposer(), /Step \d/)
    await view.close()
  }
  assert.equal(planReads.length, before)
})

test('a server without the read leaves the chat as it was', async () => {
  load('old-1')
  oldServer.add('old-1')
  publishRuntimeStates([['ada', running('old-1')]])
  const view = await open('old-1')

  assert.doesNotMatch(await aboveComposer(), /Step \d/)
  assert.ok(view.container.textContent?.includes('Pronto, resumo feito.'))
  await view.close()
})

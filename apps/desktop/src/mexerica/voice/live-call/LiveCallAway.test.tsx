import { expect, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const sent: string[] = []
const dom = new Window()
const browser: Record<string, unknown> = {
  window: Object.assign(dom, {
    api: {
      mexericaLiveCallStart: () => Promise.resolve(void sent.push('start')),
      mexericaLiveCallSend: () => Promise.resolve(),
      mexericaLiveCallHangup: () => Promise.resolve(void sent.push('hangup')),
      onMexericaLiveCallEvent: () => () => {},
    },
  }),
  navigator: dom.navigator,
  document: dom.document,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] ??= (dom as unknown as Record<string, unknown>)[key]
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const asked: string[] = []

mock.module('../../notification-target/access', () => ({
  confirmConversationAccess: (sessionId: string) => {
    asked.push(sessionId)

    return Promise.resolve(true)
  },
}))

const { createRoot } = await import('react-dom/client')
const { createWorkspaceState, teamScopeOf } =
  await import('../../../app/workspace/store/workspaceState')
const { LiveCallAway } = await import('./LiveCallAway')
const { liveCalls } = await import('./store')
const { onReveal } = await import('./scopes')

test('the name on the bar goes back to the conversation and leaves the call as it was', async () => {
  const focused: string[] = []
  const state = { ...createWorkspaceState(), teamsKnown: true, teamScope: teamScopeOf('loja') }
  const store = { getState: () => state }
  const container = document.createElement('div')
  const root = createRoot(container)

  document.body.append(container)
  const revealed: string[] = []

  onReveal((sessionId) => revealed.push(sessionId))
  liveCalls.start(
    { sessionId: 'conversa-a', teamId: 'loja', provider: 'openai', language: 'pt' },
    'Atendente da Loja',
  )
  await Bun.sleep(0)
  liveCalls.setMuted(true)
  act(() =>
    root.render(
      createElement(LiveCallAway, {
        pane: () => store as never,
        focusSession: (sessionId: string) => {
          focused.push(sessionId)

          return true
        },
      }),
    ),
  )
  const name = container.querySelector<HTMLButtonElement>(
    '[aria-label="Open conversation: Atendente da Loja"]',
  )

  expect(name?.tagName).toBe('BUTTON')
  await act(async () => {
    name?.click()
    await Bun.sleep(0)
  })
  expect(focused).toEqual(['conversa-a'])
  expect(asked).toEqual(['conversa-a'])
  expect(sent).toEqual(['start'])
  expect(liveCalls.current()?.muted).toBe(true)
  // A pane whose panel covers the conversation hears it must come into view.
  expect(revealed).toEqual(['conversa-a'])
  act(() => root.unmount())
  liveCalls.dismiss()
})

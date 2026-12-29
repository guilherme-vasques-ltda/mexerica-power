import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type {
  AwayBot,
  ChatTurnPause,
  PauseActionResult,
  TurnPause,
  TurnPauseCapabilities,
} from '../../../shared/mexerica/turn-pause'

// Run with: cd apps/desktop && bun test src/mexerica/turn-pause/TurnPauseCard.test.tsx

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  navigator: dom.navigator,
  MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
  localStorage: { getItem: () => 'pt-BR', setItem: () => {} },
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const answers: unknown[][] = []
let result: PauseActionResult = 'done'
let release: (() => void) | undefined

Object.assign(dom, {
  api: {
    mexericaAnswerTurnPause: (...args: unknown[]) => {
      answers.push(args)

      return new Promise<PauseActionResult>((resolve) => {
        release = () => {
          resolve(result)
        }
      })
    },
  },
})

const { TurnPauseCard } = await import('./TurnPauseCard')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { ChatTurnPauseSlot } = await import('./ChatTurnPauseSlot')
const { createRoot } = await import('react-dom/client')

const all: TurnPauseCapabilities = { continue: true, cancel: true, reassign: true, chats: true }
const pause: TurnPause = {
  id: 'p1',
  code: 'repeat',
  count: 12,
  tool: 'Read',
  candidates: [
    { sessionId: 'bot-b', title: 'Frida' },
    { sessionId: 'bot-c', title: 'Tarsila' },
  ],
}
const key = ['pause']

async function render(over: { pause?: TurnPause; capabilities?: TurnPauseCapabilities } = {}) {
  const host = document.createElement('div')

  document.body.append(host as never)
  const root = createRoot(host as never)
  const client = new QueryClient()

  client.setQueryData(key, over.pause ?? pause)
  await act(async () => {
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(TurnPauseCard, {
          pause: over.pause ?? pause,
          capabilities: over.capabilities ?? all,
          sessionId: 's1',
          teamId: 'team1',
          queryKey: key,
        }),
      ),
    )
  })

  return { host, client }
}

const buttons = (host: Element) => [...host.querySelectorAll('button')] as HTMLButtonElement[]
const named = (host: Element, text: string) => buttons(host).find((b) => b.textContent === text)
const click = (button: HTMLButtonElement | undefined) =>
  act(async () => {
    button?.click()
  })
const settle = () => act(async () => new Promise((r) => setTimeout(r, 10)))

test('the card has the three answers and says what happened in the app language', async () => {
  answers.length = 0
  const { host } = await render()

  expect(host.textContent).toContain('O Agente repetiu a mesma ação 12 vezes e parou.')
  expect(buttons(host).map((b) => b.textContent)).toEqual(['Continuar', 'Reatribuir', 'Cancelar'])
  expect(host.querySelector('[role="group"]')).not.toBeNull()
})

test('Continue sends one answer, and a second click while it works sends nothing', async () => {
  answers.length = 0
  const { host } = await render()

  await click(named(host, 'Continuar'))
  expect(buttons(host).every((b) => b.disabled)).toBe(true)
  expect(host.textContent).toContain('Continuando…')
  await click(buttons(host)[0])
  await click(buttons(host)[0])
  expect(answers).toEqual([['s1', 'p1', 'continue', 'team1', undefined]])
  result = 'done'
  await act(async () => release?.())
  await settle()
})

test('Cancel answers once and the card leaves when the server took it', async () => {
  answers.length = 0
  result = 'done'
  const { host, client } = await render()

  await click(named(host, 'Cancelar'))
  await act(async () => release?.())
  await settle()
  expect(answers).toEqual([['s1', 'p1', 'cancel', 'team1', undefined]])
  expect(client.getQueryData(key)).toBeNull()
})

test('Reassign asks which Bot of the group, then sends the one chosen', async () => {
  answers.length = 0
  result = 'done'
  const { host } = await render()

  await click(named(host, 'Reatribuir'))
  expect(answers).toHaveLength(0)
  expect(buttons(host).map((b) => b.textContent)).toEqual(['Frida', 'Tarsila', 'Voltar'])
  await click(named(host, 'Tarsila'))
  await act(async () => release?.())
  await settle()
  expect(answers).toEqual([['s1', 'p1', 'reassign', 'team1', 'bot-c']])
})

test('Reassign is not offered for a task that is not in a group, or on a server without it', async () => {
  const alone = await render({ pause: { ...pause, candidates: [] } })

  expect(buttons(alone.host).map((b) => b.textContent)).toEqual(['Continuar', 'Cancelar'])
  const old = await render({ capabilities: { ...all, reassign: false } })

  expect(buttons(old.host).map((b) => b.textContent)).toEqual(['Continuar', 'Cancelar'])
})

test('an answer the server refused says why and does not run twice', async () => {
  answers.length = 0
  result = 'settled'
  const { host, client } = await render()

  await click(named(host, 'Continuar'))
  await act(async () => release?.())
  await settle()
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(
    'Isto já foi resolvido em outro lugar.',
  )
  expect(client.getQueryData(key)).toBeNull()
  expect(answers).toHaveLength(1)
})

test('a failure to send keeps the card and lets the person try again', async () => {
  answers.length = 0
  result = 'failed'
  const { host, client } = await render()

  await click(named(host, 'Continuar'))
  await act(async () => release?.())
  await settle()
  expect(host.querySelector('[role="alert"]')).not.toBeNull()
  expect(client.getQueryData(key)).not.toBeNull()
  expect(named(host, 'Continuar')?.disabled).toBe(false)
})

const chatPause: ChatTurnPause = { ...pause, sessionId: 'bot-a', botName: 'Nina', canDecide: true }

async function renderChat(pauses: (ChatTurnPause | AwayBot)[], group = true, chats = true) {
  Object.assign(dom, {
    api: {
      ...(dom as unknown as { api: object }).api,
      mexericaTurnPauseCapabilities: () => Promise.resolve({ ...all, chats }),
      mexericaChatTurnPauses: (...args: unknown[]) => {
        reads.push(args)

        return Promise.resolve([...pauses])
      },
    },
  })
  const host = document.createElement('div')

  document.body.append(host as never)
  const client = new QueryClient()

  await act(async () => {
    createRoot(host as never).render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(
          CurrentUserContext.Provider,
          { value: { id: 'u1' } as never },
          createElement(ChatTurnPauseSlot, {
            teamId: 'team1',
            chatId: 'chat1',
            group,
            visible: true,
            revision: '1',
          }),
        ),
      ),
    )
  })
  await settle()
  await settle()

  return host
}

const reads: unknown[][] = []

test('a chat shows the card of its Bot, and the answer goes to the Bot’s own conversation', async () => {
  answers.length = 0
  reads.length = 0
  result = 'done'
  const open = [chatPause]
  const host = await renderChat(open, false)

  expect(reads[0]).toEqual(['chat1', 'team1'])
  expect(host.textContent).toContain('O Agente repetiu a mesma ação 12 vezes e parou.')
  expect(host.textContent).not.toContain('Nina')
  await click(named(host, 'Continuar'))
  open.length = 0
  await act(async () => release?.())
  await settle()
  expect(answers).toEqual([['bot-a', 'p1', 'continue', 'team1', undefined]])
  expect(host.querySelector('[role="group"]')).toBeNull()
})

test('a group names each Bot, and who does not take care of one gets no buttons', async () => {
  const host = await renderChat([
    chatPause,
    { ...chatPause, id: 'p2', sessionId: 'bot-z', botName: 'Ada', canDecide: false },
  ])
  const [mine, theirs] = [...host.querySelectorAll('[role="group"]')]

  expect(mine?.textContent).toContain('Nina')
  expect(mine?.querySelectorAll('button')).toHaveLength(3)
  expect(theirs?.textContent).toContain('Ada')
  expect(theirs?.textContent).toContain(
    'Quem cuida deste Agente decide. Uma nova mensagem sua também faz ele continuar.',
  )
  expect(theirs?.querySelectorAll('button')).toHaveLength(0)
})

test('a Bot paused elsewhere is one quiet line, without a reason or buttons', async () => {
  const host = await renderChat([
    { away: true, id: 'away:bot-a', sessionId: 'bot-a', botName: 'Nina', canDecide: false },
  ])

  expect(host.querySelector('[role="status"]')?.textContent).toBe(
    'Nina · Este Agente está em pausa. Ele responde quando voltar.',
  )
  expect(host.querySelector('[role="group"]')).toBeNull()
  expect(host.querySelectorAll('button')).toHaveLength(0)
})

test('a server that does not list the pauses of a chat is never asked', async () => {
  reads.length = 0
  const host = await renderChat([chatPause], true, false)

  expect(reads).toEqual([])
  expect(host.querySelector('[role="group"]')).toBeNull()
})

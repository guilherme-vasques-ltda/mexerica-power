import { afterEach, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { QuickQuestionRequest } from '../../../shared/mexerica/quick-question'
import type { UserInfo } from '../../types'

const dom = new Window()
const asked: QuickQuestionRequest[] = []
const stopped: string[] = []

Object.assign(dom, {
  api: {
    mexericaQuickQuestionOffer: () =>
      Promise.resolve({
        version: 1,
        ai: 'ready',
        connections: [{ runtimeId: 'mine', label: 'My AI', models: [] }],
        research: { service: 'Exa', ready: true, callsPerQuestion: 3, callsPerDay: 50 },
      }),
    mexericaAskQuickQuestion: (request: QuickQuestionRequest) => {
      asked.push(request)

      return new Promise(() => {})
    },
    mexericaCancelQuickQuestion: (id: string) => {
      stopped.push(id)

      return Promise.resolve()
    },
  },
})
Object.assign(globalThis, {
  window: dom,
  document: dom.document,
  localStorage: dom.localStorage,
  HTMLElement: dom.HTMLElement,
  HTMLTextAreaElement: dom.HTMLTextAreaElement,
  Element: dom.Element,
  Node: dom.Node,
  Event: dom.Event,
  CustomEvent: dom.CustomEvent,
  MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
})
Object.defineProperty(globalThis, 'navigator', { value: dom.navigator, configurable: true })

const { createRoot } = await import('react-dom/client')
const { setStorageAccount } = await import('../../app/accountStorage')
const { queryClient } = await import('../../lib/query/client')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { QuickQuestionHost } = await import('./QuickQuestionHost')
const { openQuickQuestion } = await import('./open')

const settle = () => act(async () => await new Promise((resolve) => setTimeout(resolve, 30)))
const field = () => dom.document.querySelector('textarea') as unknown as HTMLTextAreaElement
let root: ReturnType<typeof createRoot> | undefined

/** Pane A is the active one; pane B sits beside it, on `other`, or is closed. */
const show = (other: string | null) =>
  act(async () =>
    root?.render(
      <CurrentUserContext.Provider value={{ id: 'ana' } as UserInfo}>
        <QuickQuestionHost key="a" teamId="team" userId="ana" active />
        {other && <QuickQuestionHost key="b" teamId={other} userId="ana" active={false} />}
      </CurrentUserContext.Provider>,
    ),
  )

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  queryClient.clear()
  dom.document.body.innerHTML = ''
})

test('only the pane that asked stops its question when it leaves', async () => {
  setStorageAccount('ana@server')
  const host = dom.document.createElement('div')

  dom.document.body.append(host)
  root = createRoot(host as unknown as Element)
  await show('team')
  await act(async () => openQuickQuestion('team'))
  await settle()
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')?.set

    set?.call(field(), 'When?')
    field().dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
  await act(async () => {
    field().dispatchEvent(
      new dom.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }) as unknown as Event,
    )
  })
  await settle()
  expect(asked).toHaveLength(1)

  await show('another')
  await show('team')
  await show(null)
  await settle()
  expect(stopped).toEqual([])

  await act(async () => root?.unmount())
  root = undefined
  expect(stopped).toEqual([asked[0]!.id])
})

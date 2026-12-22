import assert from 'node:assert/strict'

import { setSystemTime, test } from 'bun:test'
import { Window } from 'happy-dom'

import type { PanelAction, PanelView } from '../../../shared/mexerica/show-on-screen'

const window = new Window({ url: 'http://localhost' })

Object.assign(globalThis, {
  window,
  document: window.document,
  navigator: window.navigator,
  localStorage: window.localStorage,
  HTMLElement: window.HTMLElement,
  Element: window.Element,
  Node: window.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
})
URL.createObjectURL = () => 'blob:preview'
URL.revokeObjectURL = () => {}

const { act } = await import('react')
const { createRoot } = await import('react-dom/client')
const { AskPanel } = await import('./AskPanel')

const view: PanelView = {
  kind: 'preview',
  image: new Uint8Array([137, 80, 78, 71]),
  text: 'O que significam estas linhas?',
  destination: 'Bot de Vendas',
  revision: 0,
  sending: false,
  problem: null,
}

test('Ctrl+Enter meant for the app before the preview does not send it', async () => {
  const actions: PanelAction[] = []
  const host = document.createElement('div')

  document.body.append(host)
  const root = createRoot(host)
  const press = (repeat = false) =>
    act(async () => {
      host.querySelector('textarea')!.dispatchEvent(
        new window.KeyboardEvent('keydown', {
          key: 'Enter',
          ctrlKey: true,
          repeat,
          bubbles: true,
          cancelable: true,
        }) as unknown as Event,
      )
    })
  const start = new Date('2026-12-22T12:00:00Z').getTime()

  try {
    setSystemTime(new Date(start))
    await act(async () => root.render(<AskPanel view={view} act={(a) => actions.push(a)} />))
    await press()
    setSystemTime(new Date(start + 900))
    await press()
    assert.deepEqual(actions, [])
    setSystemTime(new Date(start + 1_100))
    await press(true)
    assert.deepEqual(actions, [])
    await press()
    assert.deepEqual(actions, [{ kind: 'send', text: view.text, revision: 0 }])
  } finally {
    setSystemTime()
    await act(async () => root.unmount())
  }
})

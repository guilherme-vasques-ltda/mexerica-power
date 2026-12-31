import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const installed: string[] = []

const real = await import('../../../api')

mock.module('../../../api', () => ({
  ...real,
  api: {
    ...real.api,
    localRuntimeInstallAgent: async (provider: string) => {
      installed.push(provider)

      return { agents: { [provider]: { cli: { installed: true } } } }
    },
  },
}))
mock.module('../../ui/toast', () => ({
  toast: { success: () => undefined, error: () => undefined, apiError: () => undefined },
}))

const { TurnInterruptedPartView } = await import('./TurnInterruptedPartView')
const { TurnSwitchAgentContext } = await import('./turnFailureActions')
const { normalizeTurnInterruptedPart } = await import('./turnInterrupted')

test('a broken Codex on this computer offers its installer on the failed turn', async () => {
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  }

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  // As the transcript stores it, so a reloaded conversation shows the same line.
  const part = normalizeTurnInterruptedPart({
    type: 'turn-interrupted',
    id: 'r1:interrupted',
    reason: 'error',
    message:
      "This runtime couldn't start on its computer. Install it there again, then resend your message.",
    createdAt: '2026-11-18T08:00:00Z',
    cause: 'cli',
  })!
  const render = (reinstall?: 'codex') =>
    act(() =>
      root.render(
        createElement(
          TurnSwitchAgentContext.Provider,
          { value: { partId: part.id, switchAgent: () => undefined, reinstall } },
          createElement(TurnInterruptedPartView, { part }),
        ),
      ),
    )
  const install = () =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === 'Install Codex')

  await render('codex')
  assert.ok(install(), 'Install Codex leads the line')
  await act(async () => {
    install()!.dispatchEvent(new dom.MouseEvent('click', { bubbles: true }) as unknown as Event)
  })
  assert.deepEqual(installed, ['codex'])

  // Another computer's agent: this computer's installer cannot repair it.
  await render()
  assert.equal(install(), undefined)
  act(() => root.unmount())
})

test('OpenCode that did not open says what to do, though the server names no cause', async () => {
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  }

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const part = normalizeTurnInterruptedPart({
    type: 'turn-interrupted',
    id: 'r2:interrupted',
    reason: 'error',
    message:
      'OpenCode could not start. Send your message again. If it keeps failing, update OpenCode on the computer or choose another AI for the Bot.',
    createdAt: '2026-12-21T08:00:00Z',
  })!

  await act(() => root.render(createElement(TurnInterruptedPartView, { part })))
  assert.match(container.textContent ?? '', /Send your message again/u)
  await act(() => root.unmount())
})

test('a Task that ended without an answer shows the line the server wrote for the person', async () => {
  const { renderToStaticMarkup } = await import('react-dom/server')
  const message = 'O Bot fez o trabalho, mas não escreveu a resposta.'
  const part = normalizeTurnInterruptedPart({
    type: 'turn-interrupted',
    id: 'm1:no-reply',
    reason: 'error',
    message,
    createdAt: '2026-12-22T08:00:00Z',
    code: 'no_reply',
  })!

  assert.ok(
    renderToStaticMarkup(createElement(TurnInterruptedPartView, { part })).includes(message),
  )
})

test('a model that may not read this conversation shows why, and opens the model list', async () => {
  const { renderToStaticMarkup } = await import('react-dom/server')
  const message = 'Este modelo gratuito pode usar seus dados para melhorar ou treinar a IA.'
  const stored = {
    type: 'turn-interrupted',
    id: 'm2:interrupted',
    reason: 'error',
    message,
    createdAt: '2026-12-31T08:00:00Z',
    code: 'no_reply',
    fix: 'choose_model',
  }
  const shown = renderToStaticMarkup(
    createElement(TurnInterruptedPartView, { part: normalizeTurnInterruptedPart(stored)! }),
  )

  assert.ok(shown.includes(message))
  assert.match(shown, />Choose another model</u)
})

test('a failure without a cause says its next step, and hides an unknown raw error', async () => {
  const { renderToStaticMarkup } = await import('react-dom/server')
  const shown = (message: string) =>
    renderToStaticMarkup(
      createElement(TurnInterruptedPartView, {
        part: normalizeTurnInterruptedPart({
          type: 'turn-interrupted',
          id: 'r3:interrupted',
          reason: 'error',
          message,
          createdAt: '2026-12-29T08:00:00Z',
        })!,
      }),
    )

  assert.match(
    shown('The AI returned an incomplete or invalid action.'),
    /The AI returned an incomplete or invalid action\./u,
  )
  assert.match(
    shown(
      'The AI returned an incomplete or invalid action. An earlier action may already have run. Check the conversation before sending again.',
    ),
    /An earlier action may already have run\./u,
  )
  assert.match(
    shown(
      "This computer couldn't reach the model provider's API. Check its network, proxy or VPN, then resend your message.",
    ),
    /Check its internet, proxy or VPN/u,
  )
  // A computer's own name never picks another reason.
  assert.match(
    shown(
      "The agent failed before it could answer. Nuphos Desktop on offline Mac is out of date. The downloaded update is ready. Quit Nuphos fully (⌘Q on a Mac) and reopen it to install it. If it doesn't close, quit it again.",
    ),
    /offline Mac is out of date/u,
  )
  assert.doesNotMatch(shown('Unable to connect to API (EPROTO)'), /EPROTO/u)
})

// Media that a library or a stream draws inside a private area still needs its own button.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, useEffect, useRef } from 'react'

import type { ReactNode } from 'react'

const dom = new Window()

dom.localStorage.setItem('mexerica.broadcast-mode.v1', '1')
Object.assign(dom, {
  api: new Proxy({ mexericaReportPdf: () => Promise.resolve(new Uint8Array([1])) } as object, {
    get: (api, name) => Reflect.get(api, name) ?? (() => new Promise(() => {})),
  }),
})
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

mock.module('../../views/useLiveDesktop', () => ({
  useLiveDesktop: () => ({
    host: useRef(null),
    phase: { kind: 'connected' },
    holding: false,
    hold: () => {},
    retry: () => {},
  }),
}))
mock.module('../../components/agent/MessageResponse', () => ({
  MessageResponse: ({ children }: { children: ReactNode }) => createElement('div', null, children),
}))
const snapshot = await import('../reports/snapshot')

mock.module('../reports/snapshot', () => ({
  ...snapshot,
  snapshotOf: () => Promise.resolve('<p/>'),
}))
mock.module('../../components/agent/artifacts/ArtifactFrame', () => ({
  ArtifactFrame: ({ onReady }: { onReady: (frame: unknown) => void }) => {
    useEffect(() => onReady({ contentWindow: {} }), [])

    return null
  },
}))
mock.module('../reports/ReportPdfPreview', () => ({ default: () => createElement('canvas') }))

const { ComputerCard } = await import('../../components/agent/panel/ComputerCard')
const { ReportPage } = await import('../reports/ReportPage')
const { createRoot } = await import('react-dom/client')

async function render(node: ReactNode) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => root.render(node))
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)))

  return { container, unmount: () => act(() => root.unmount()) }
}

async function coveredThenShown(media: Element, kind: string, container: unknown) {
  const host = container as HTMLElement
  const button = (label: string) =>
    host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)

  assert.ok(media.closest('[data-private-area]'))
  assert.equal(media.closest('[data-media-revealed]'), null)
  assert.ok(button(`Show ${kind}`), `Show ${kind}`)
  await act(async () => button(`Show ${kind}`)!.click())
  assert.ok(media.closest('[data-media-revealed]'))
  assert.ok(button(`Hide ${kind}`))
}

test('the computer in a conversation card is covered and can be shown', async () => {
  const { container, unmount } = await render(
    createElement(ComputerCard, {
      toolCallId: 'call',
      question: 'Sign in',
      body: '',
      desktop: { deviceId: 'box', display: 2, title: 'Box' },
      state: 'open',
    }),
  )
  // The stream draws into this box, outside React.
  const picture = dom.document.createElement('video')

  container.querySelector('.absolute.inset-0.flex')!.append(picture)
  await coveredThenShown(picture as unknown as Element, 'preview', container)
  await unmount()
})

test('the printed report preview is covered and can be shown', async () => {
  const { container, unmount } = await render(
    createElement(ReportPage, {
      teamId: 'team',
      version: {
        kind: 'html',
        title: 'Report',
        version: 1,
        content: '<p/>',
        toolCallId: 'a',
        artifactId: 'r',
      },
      report: { pdf: true, show: () => {} },
      onError: () => {},
    }),
  )

  await coveredThenShown(
    container.querySelector('canvas') as unknown as Element,
    'document',
    container,
  )
  await unmount()
})

import assert from 'node:assert/strict'

import { beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  writable: true,
  value: dom.navigator,
})
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
  configurable: true,
  writable: true,
  value: true,
})

const { BergaVisualGuide } = await import('./BergaVisualGuide')
const { isVisualGuideCompleted, reopenVisualGuide } = await import('./visualGuideStore')
const { createRoot } = await import('react-dom/client')

function mountTarget(name: string) {
  const el = dom.document.createElement('button')

  el.setAttribute('data-tour-target', name)
  el.getBoundingClientRect = () =>
    ({
      top: 40,
      left: 8,
      width: 36,
      height: 36,
      right: 44,
      bottom: 76,
      x: 8,
      y: 40,
      toJSON: () => ({}),
    }) as DOMRect
  dom.document.body.append(el)

  return el
}

beforeEach(() => {
  dom.localStorage.clear()
  dom.document.body.innerHTML = ''
})

async function renderGuide(onAskBerga?: (prompt: string) => void) {
  const host = dom.document.createElement('div')

  dom.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)

  await act(async () =>
    root.render(
      createElement(BergaVisualGuide, {
        teamId: 'team-1',
        userId: 'user-1',
        visible: true,
        onAskBerga,
      }),
    ),
  )

  return {
    host,
    click: async (label: string) => {
      const btn = [...host.querySelectorAll('button')].find(
        (node) => node.textContent?.trim() === label,
      ) as unknown as HTMLButtonElement | undefined

      assert.ok(btn, `expected button "${label}"`)
      await act(async () => btn.click())
    },
    unmount: () => act(async () => root.unmount()),
  }
}

test('walks through all 4 stops, spotlights real targets, persists completion, and supports replay', async () => {
  mountTarget('inbox')
  mountTarget('bots')
  mountTarget('connectors')
  mountTarget('settings')

  const view = await renderGuide()

  assert.match(view.host.textContent ?? '', /Your Inbox for approvals/)
  assert.ok(dom.document.querySelector('[data-ui-spotlight="inbox"]'))
  const inboxImgs = [...view.host.querySelectorAll('img')].map(
    (img) => img.getAttribute('src') ?? '',
  )

  assert.ok(inboxImgs.some((src) => src.includes('/mexerica/mexeriquinhas/suporte/')))
  assert.equal(
    inboxImgs.some((src) => src.includes('/gentileza/')),
    false,
  )

  await view.click('Next')
  assert.match(view.host.textContent ?? '', /My Agents and your team/)
  assert.ok(dom.document.querySelector('[data-ui-spotlight="bots"]'))
  const botsImgs = [...view.host.querySelectorAll('img')].map(
    (img) => img.getAttribute('src') ?? '',
  )

  assert.ok(botsImgs.some((src) => src.includes('/mexerica/mexeriquinhas/berga/')))
  assert.ok(botsImgs.some((src) => src.includes('/mexerica/mexeriquinhas/suporte/')))
  assert.ok(botsImgs.some((src) => src.includes('/mexerica/mexeriquinhas/assistente/')))
  assert.equal(
    botsImgs.some((src) => src.includes('/gentileza/') || src.includes('/agendrica/')),
    false,
  )

  await view.click('Next')
  assert.match(view.host.textContent ?? '', /Connectors, Agent by Agent/)
  assert.ok(dom.document.querySelector('[data-ui-spotlight="connectors"]'))

  await view.click('Next')
  assert.match(view.host.textContent ?? '', /Other computers, mobile, VPS & Team/)
  assert.ok(dom.document.querySelector('[data-ui-spotlight="settings"]'))

  await view.click('Done')
  assert.equal(isVisualGuideCompleted('team-1', 'user-1'), true)
  assert.equal(view.host.querySelector('[data-berga-visual-guide]'), null)

  await act(async () => {
    reopenVisualGuide('team-1', 'user-1')
  })
  assert.equal(isVisualGuideCompleted('team-1', 'user-1'), false)
  assert.ok(view.host.querySelector('[data-berga-visual-guide]'))
  await view.unmount()
})

test('Escape dismisses the guide and quick-ask chips send prompts to Berga', async () => {
  mountTarget('inbox')
  mountTarget('settings')
  const asked: string[] = []
  const view = await renderGuide((prompt) => asked.push(prompt))

  await view.click('Next')
  await view.click('Next')
  await view.click('Next')
  await view.click('Help me connect a VPS')
  assert.deepEqual(asked, ['Help me connect a VPS'])
  assert.equal(isVisualGuideCompleted('team-1', 'user-1'), true)

  await act(async () => {
    reopenVisualGuide('team-1', 'user-1')
  })
  assert.ok(view.host.querySelector('[data-berga-visual-guide]'))

  // An Escape already handled by a modal, composer, or popover must NOT dismiss the guide.
  await act(async () => {
    const handled = new dom.KeyboardEvent('keydown', { key: 'Escape', cancelable: true })

    handled.preventDefault()
    dom.window.dispatchEvent(handled)
  })
  assert.equal(isVisualGuideCompleted('team-1', 'user-1'), false)
  assert.ok(view.host.querySelector('[data-berga-visual-guide]'))

  // Reopening mid-tour resets back to stop 1.
  await view.click('Next')
  assert.match(view.host.textContent ?? '', /My Agents and your team/)
  await act(async () => {
    reopenVisualGuide('team-1', 'user-1')
  })
  assert.match(view.host.textContent ?? '', /Your Inbox for approvals/)

  // Unhandled Escape dismisses the guide cleanly.
  await act(async () => {
    dom.window.dispatchEvent(new dom.KeyboardEvent('keydown', { key: 'Escape', cancelable: true }))
  })
  assert.equal(isVisualGuideCompleted('team-1', 'user-1'), true)
  assert.equal(isVisualGuideCompleted('team-2', 'user-1'), false)
  assert.equal(view.host.querySelector('[data-berga-visual-guide]'), null)
  await view.unmount()
})

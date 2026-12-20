import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { DEFAULT_AUTO_COMPACTION } from '../../../shared/mexerica/auto-compaction'

import type { AutoCompaction, AutoCompactionPatch } from '../../../shared/mexerica/auto-compaction'

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  Event: dom.Event,
  MouseEvent: dom.MouseEvent,
  ResizeObserver: dom.ResizeObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  localStorage: { getItem: () => 'en', setItem: () => {} },
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

let role = 'ADMINISTRATOR'
let settings: AutoCompaction | null
let reads = 0
const patches: AutoCompactionPatch[] = []

Object.assign(dom, {
  api: {
    atlasListTeamMembers: async () => [{ id: 'person', role }],
    mexericaReadAutoCompaction: async () => {
      reads++

      return settings
    },
    mexericaSaveAutoCompaction: async (_team: string, patch: AutoCompactionPatch) => {
      patches.push(patch)
      settings = { ...settings!, ...patch }

      return settings
    },
  },
})

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { AutoCompactionSection } = await import('./AutoCompactionSection')

const settle = async () => {
  for (let index = 0; index < 6; index++) await act(() => Bun.sleep(5))
}

async function show(run: (node: HTMLElement) => Promise<void>) {
  const node = dom.document.createElement('div') as unknown as HTMLElement
  const root = createRoot(node)

  dom.document.body.append(node as never)
  try {
    await act(() => root.render(<AutoCompactionSection teamId="team" userId="person" />))
    await settle()
    await run(node)
  } finally {
    await act(() => root.unmount())
    node.remove()
    queryClient.clear()
  }
}

test('shows nothing on an old server or for someone without administrator access', async () => {
  role = 'VIEWER'
  settings = DEFAULT_AUTO_COMPACTION
  await show(async (node) => {
    assert.equal(node.querySelector('section'), null)
    assert.equal(reads, 0)
  })

  role = 'ADMINISTRATOR'
  settings = null
  await show(async (node) => {
    assert.equal(node.querySelector('section'), null)
    assert.equal(reads, 1)
  })
})

test('shows 300K, saves a keyboard adjustment and restores the enabled default in one click', async () => {
  settings = DEFAULT_AUTO_COMPACTION
  patches.length = 0
  await show(async (node) => {
    const slider = node.querySelector<HTMLInputElement>('input[type="range"]')!
    const toggle = node.querySelector<HTMLButtonElement>('[role="switch"]')!
    const [save, reset] = node.querySelectorAll<HTMLButtonElement>('button:not([role="switch"])')

    assert.match(node.textContent!, /300K/)
    assert.equal(slider.getAttribute('aria-valuetext'), '300,000')
    assert.equal(reset.disabled, true)
    await act(() => {
      slider.focus()
      slider.dispatchEvent(
        new dom.KeyboardEvent('keydown', {
          key: 'ArrowRight',
          bubbles: true,
        }) as unknown as KeyboardEvent,
      )
    })
    assert.equal(slider.value, '320000')
    await act(() => save.click())
    await settle()
    await act(() => toggle.click())
    await settle()
    assert.equal(slider.disabled, true)
    await act(() => reset.click())
    await settle()
    assert.equal(slider.disabled, false)
    assert.equal(slider.value, '300000')
    assert.deepEqual(patches, [
      { compactAtTokens: 320_000 },
      { enabled: false },
      { compactAtTokens: 300_000, enabled: true },
    ])
  })
})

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
      const { compactAtTokens, enabled = settings!.enabled } = patch
      // Like the server: a save answers without the price step, and `null` restores the default.
      const { priceStep: _step, ...held } = settings!

      settings = {
        ...held,
        enabled,
        compactAtTokens:
          compactAtTokens === null ? 300_000 : (compactAtTokens ?? held.compactAtTokens),
        ...(held.automatic !== undefined &&
          compactAtTokens !== undefined && { automatic: compactAtTokens === null }),
      }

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

async function show(
  run: (node: HTMLElement) => Promise<void>,
  props: { inConversation?: boolean; model?: string; modelLimit?: number } = {},
) {
  const node = dom.document.createElement('div') as unknown as HTMLElement
  const root = createRoot(node)

  dom.document.body.append(node as never)
  try {
    await act(() => root.render(<AutoCompactionSection teamId="team" userId="person" {...props} />))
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

const buttons = (node: HTMLElement) =>
  node.querySelectorAll<HTMLButtonElement>('button:not([role="switch"])')

const pressRight = (slider: HTMLInputElement) =>
  act(() => {
    slider.focus()
    slider.dispatchEvent(
      new dom.KeyboardEvent('keydown', {
        key: 'ArrowRight',
        bubbles: true,
      }) as unknown as KeyboardEvent,
    )
  })

test('shows 300K, saves a keyboard adjustment and restores the enabled default in one click', async () => {
  settings = { ...DEFAULT_AUTO_COMPACTION, automatic: true }
  patches.length = 0
  await show(async (node) => {
    const slider = node.querySelector<HTMLInputElement>('input[type="range"]')!
    const toggle = node.querySelector<HTMLButtonElement>('[role="switch"]')!
    const [save, reset] = buttons(node)

    assert.match(node.textContent!, /300K/)
    assert.equal(slider.getAttribute('aria-valuetext'), '300,000')
    assert.equal(reset.disabled, true)
    await pressRight(slider)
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
      { compactAtTokens: null, enabled: true },
    ])
  })
})

test('says why a model is summarized earlier, and stops once a limit is saved', async () => {
  const onDefault = { ...DEFAULT_AUTO_COMPACTION, automatic: true }
  const why = /From about 272,000 tokens.*summarized at 240,000 tokens/
  const conversation = { inConversation: true, model: 'gpt-6.2-sol', modelLimit: 500_000 }
  const pressLeft = (slider: HTMLInputElement) =>
    act(() => {
      slider.dispatchEvent(
        new dom.KeyboardEvent('keydown', {
          key: 'ArrowLeft',
          bubbles: true,
        }) as unknown as KeyboardEvent,
      )
    })

  settings = onDefault
  await show(async (node) =>
    assert.match(node.textContent!, /On the default, a model that charges/),
  )

  settings = { ...onDefault, priceStep: { above: 272_000, compactAt: 240_000, minWindow: 272_001 } }
  patches.length = 0
  await show(async (node) => {
    const slider = node.querySelector<HTMLInputElement>('input[type="range"]')!
    const [save, reset] = buttons(node)

    assert.match(node.textContent!, why)
    assert.equal(reset.disabled, true)
    // Moving away and back: 300K chosen is not the same as 300K by default.
    await pressRight(slider)
    assert.doesNotMatch(node.textContent!, why)
    await pressLeft(slider)
    assert.equal(slider.value, '300000')
    await act(() => save.click())
    await settle()
    assert.deepEqual(patches.at(-1), { compactAtTokens: 300_000 })
    assert.doesNotMatch(node.textContent!, why)
    assert.equal(reset.disabled, false)
    await act(() => reset.click())
    await settle()
    assert.deepEqual(patches.at(-1), { enabled: true, compactAtTokens: null })
  }, conversation)

  // Switched off, neither screen promises a summary.
  for (const props of [conversation, {}]) {
    settings = { ...settings!, automatic: true, enabled: false }
    await show(async (node) => assert.doesNotMatch(node.textContent!, /charges/), props)
  }

  // A price that starts at the step reaches a window of exactly that size.
  settings = { ...onDefault, priceStep: { above: 200_000, compactAt: 180_000, minWindow: 200_000 } }
  await show(async (node) => assert.match(node.textContent!, /summarized at 180,000 tokens/), {
    ...conversation,
    modelLimit: 200_000,
  })

  // Until the window is known, `haiku` may be a model without a step: promise nothing.
  settings = { ...onDefault, priceStep: { above: 100_000, compactAt: 80_000, minWindow: 200_001 } }
  for (const modelLimit of [undefined, 200_000])
    await show(async (node) => assert.doesNotMatch(node.textContent!, /charges/), {
      inConversation: true,
      model: 'haiku',
      modelLimit,
    })
  await show(async (node) => assert.match(node.textContent!, /summarized at 80,000 tokens/), {
    inConversation: true,
    model: 'haiku',
    modelLimit: 1_000_000,
  })

  // A window that ends before the step says nothing about price.
  settings = { ...onDefault, priceStep: { above: 272_000, compactAt: 240_000, minWindow: 272_001 } }
  await show(
    async (node) => {
      assert.doesNotMatch(node.textContent!, why)
      assert.match(node.textContent!, /follows its own limit of 272,000/)
    },
    { ...conversation, modelLimit: 272_000 },
  )
})

test('an older server keeps the previous default and is never sent null', async () => {
  settings = { enabled: true, compactAtTokens: 500_000 }
  patches.length = 0
  await show(async (node) => {
    assert.doesNotMatch(node.textContent!, /charges/)
    await act(() => buttons(node)[1]!.click())
    await settle()
    assert.deepEqual(patches, [{ enabled: true, compactAtTokens: 300_000 }])
    assert.equal(buttons(node)[1]!.disabled, true)
  })
})

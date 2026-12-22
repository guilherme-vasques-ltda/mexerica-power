import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { ResponseStyle, ResponseStylePatch } from '../../../shared/mexerica/response-style'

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

const saved: ResponseStylePatch[] = []
let failSave = false

Object.assign(dom, {
  api: {
    mexericaSaveResponseStyle: async (_team: string, patch: ResponseStylePatch) => {
      saved.push(patch)
      if (failSave) throw new Error('offline')

      return {} as ResponseStyle
    },
  },
})

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { ResponseStyleCard } = await import('./ResponseStyleCard')

const settle = async () => {
  for (let index = 0; index < 6; index++) await act(() => Bun.sleep(5))
}

async function show(
  style: ResponseStyle,
  canEdit: boolean,
  run: (node: HTMLElement, saves: () => number) => Promise<void>,
) {
  const node = dom.document.createElement('div') as unknown as HTMLElement
  const root = createRoot(node)
  let saves = 0

  dom.document.body.append(node as never)
  try {
    await act(() =>
      root.render(
        <ResponseStyleCard teamId="team" style={style} canEdit={canEdit} onSaved={() => saves++} />,
      ),
    )
    await settle()
    await run(node, () => saves)
  } finally {
    await act(() => root.unmount())
    node.remove()
    queryClient.clear()
  }
}

const base: ResponseStyle = { text: 'Be brief.', maxChars: 1200, isDefault: true }

function type(area: HTMLTextAreaElement, text: string) {
  const setter = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')!.set!

  setter.call(area, text)
  area.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
}

test('shows the default state, the counter and saves an edit', async () => {
  saved.length = 0
  await show(base, true, async (node, saves) => {
    const area = node.querySelector('textarea')!
    const [reset, save] = node.querySelectorAll<HTMLButtonElement>('button')

    assert.match(node.textContent!, /Using the default/)
    assert.match(node.textContent!, /9 \/ 1,200/)
    assert.equal(save.disabled, true)
    assert.equal(reset.disabled, true)
    await act(() => type(area, 'Answer in one line.'))
    assert.equal(save.disabled, false)
    await act(() => save.click())
    await settle()
    assert.deepEqual(saved, [{ text: 'Answer in one line.' }])
    assert.equal(saves(), 1)
  })
})

test('an edited style can be restored to the default', async () => {
  saved.length = 0
  await show({ ...base, isDefault: false }, true, async (node, saves) => {
    const [reset] = node.querySelectorAll<HTMLButtonElement>('button')

    assert.match(node.textContent!, /Edited/)
    assert.equal(reset.disabled, false)
    await act(() => reset.click())
    await settle()
    assert.deepEqual(saved, [{ reset: true }])
    assert.equal(saves(), 1)
  })
})

test('is read-only without edit permission', async () => {
  await show(base, false, async (node) => {
    assert.equal(node.querySelector('textarea')!.readOnly, true)
    assert.equal(node.querySelectorAll('button').length, 0)
    assert.match(node.textContent!, /Only administrators and editors can change them\./)
  })
})

test('a failed save keeps the text and does not report success', async () => {
  saved.length = 0
  failSave = true
  await show(base, true, async (node, saves) => {
    const area = node.querySelector('textarea')!

    await act(() => type(area, 'Changed.'))
    await act(() => node.querySelectorAll<HTMLButtonElement>('button')[1]!.click())
    await settle()
    assert.equal(saves(), 0)
    assert.equal(node.querySelector('textarea')!.value, 'Changed.')
  })
  failSave = false
})

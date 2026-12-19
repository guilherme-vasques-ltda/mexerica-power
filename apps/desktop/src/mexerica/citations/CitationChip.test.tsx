// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { Window } from 'happy-dom'
import { act } from 'react'

const dom = new Window({ url: 'https://chip.test/' })
const globals: Record<string, unknown> = {
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  Node: dom.Node,
  Element: dom.Element,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  Event: dom.Event,
  InputEvent: dom.InputEvent,
  KeyboardEvent: dom.KeyboardEvent,
  MouseEvent: dom.MouseEvent,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const [key, value] of Object.entries(globals)) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}

const { createRoot } = await import('react-dom/client')
const { CitationChipsList } = await import('./CitationChip.tsx')
const { addCitation, clearCitations, getCitations, useDraftCitations } =
  await import('./citationStore.ts')

function Harness({ draftKey }: { draftKey: string }) {
  const citations = useDraftCitations(draftKey)

  return <CitationChipsList draftKey={draftKey} citations={citations} />
}

test('CitationChipsList renders chips, supports comment editing, and removes citations', async () => {
  const draftKey = 'chip-test-draft'

  clearCitations(draftKey)
  const item = addCitation(
    draftKey,
    {
      source: { kind: 'file', filePath: 'src/utils.ts', startLine: 4, endLine: 8 },
      excerpt: 'export function run() {}',
      comment: 'Initial note',
    },
    { id: 'c-1', now: 1 },
  )

  assert.ok(item)

  const host = dom.document.createElement('div')

  dom.document.body.appendChild(host)
  const root = createRoot(host as unknown as Element)

  try {
    await act(async () => {
      root.render(<Harness draftKey={draftKey} />)
    })

    assert.ok(host.textContent?.includes('src/utils.ts:L4-L8'))
    assert.ok(host.textContent?.includes('export function run() {}'))
    assert.ok(host.textContent?.includes('Initial note'))

    const editBtn = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Edit citation comment"]',
    )

    assert.ok(editBtn)
    await act(async () => {
      editBtn.click()
    })

    const input = host.querySelector<HTMLInputElement>('input[type="text"]')

    assert.ok(input)
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

      setter?.call(input, 'Updated comment')
      input.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
    await act(async () => {
      input.dispatchEvent(new dom.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })

    assert.equal(getCitations(draftKey)[0]?.comment, 'Updated comment')
    assert.ok(host.textContent?.includes('Updated comment'))

    const removeBtn = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove citation src/utils.ts:L4-L8"]',
    )

    assert.ok(removeBtn)
    await act(async () => {
      removeBtn.click()
    })

    assert.equal(getCitations(draftKey).length, 0)
    assert.equal(host.querySelector('[data-citation-chip="c-1"]'), null)
  } finally {
    await act(async () => root.unmount())
    host.remove()
    clearCitations(draftKey)
  }
})

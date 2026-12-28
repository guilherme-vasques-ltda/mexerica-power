import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useState } from 'react'

import type { PageMark } from './ReviewNotes'

const dom = new Window()
const browser: Record<string, unknown> = { window: dom, navigator: dom.navigator }

browser.IS_REACT_ACT_ENVIRONMENT = true
for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

dom.localStorage.setItem('nuphos.locale', 'pt-BR')
const { createRoot } = await import('react-dom/client')
const { ReviewNotes } = await import('./ReviewNotes')

test('three captures, remove the second, verify the numbering, prepare once and cancel', async () => {
  const host = document.createElement('div')

  document.body.append(host)
  const root = createRoot(host)
  const drafts: string[][] = []
  let n = 0

  function Example() {
    const [notes, change] = useState<PageMark[] | null>(null)
    const pick = () => {
      n += 1
      change([
        ...(notes ?? []),
        {
          image: Uint8Array.of(n).buffer,
          picked: { selector: 'div', text: '', rect: { x: 0, y: 0, width: 5, height: 5 } },
          note: `mark ${String(n)}`,
        },
      ])
    }

    return (
      <ReviewNotes
        notes={notes}
        change={change}
        disabled={false}
        pick={pick}
        ready={() => drafts.push((notes ?? []).map((r) => r.note))}
      />
    )
  }
  try {
    await act(async () => root.render(<Example />))
    const click = async (label: string) => {
      const button = Array.from(host.querySelectorAll('button')).find(
        (b) => (b.getAttribute('aria-label') ?? b.textContent) === label,
      )

      assert.ok(button, label + ' ' + host.textContent)
      await act(async () => button.click())
    }

    await click('Revisar · Comentários')
    for (let i = 0; i < 3; i += 1) await click('Comentar na página')
    await click('Remover · Comentário 2')
    assert.deepEqual(
      Array.from(host.querySelectorAll('textarea'), (element) => [
        element.getAttribute('aria-label'),
        element.value,
      ]),
      [
        ['Comentário 1', 'mark 1'],
        ['Comentário 2', 'mark 3'],
      ],
    )
    assert.deepEqual(drafts, [])
    await click('Adicionar ao chat')
    await click('Cancelar')
    assert.equal(host.querySelectorAll('img').length, 0)
    assert.deepEqual(drafts, [['mark 1', 'mark 3']])
  } finally {
    await act(async () => root.unmount())
    host.remove()
    await dom.happyDOM.close()
  }
})

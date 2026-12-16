import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useRef } from 'react'

const dom = new Window()
const globals: Record<string, unknown> = {
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) globals[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(globals))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { botChipOf, botMentionChip } = await import('./composerBotMentions')
const { useComposerBotMentions } = await import('./useComposerBotMentions')

test('a focused chip opens the real menu, Escape restores the caret, and a choice changes that chip', async () => {
  const host = document.createElement('div')
  const root = createRoot(host)
  const only = { agents: [], botMentionModes: true }
  let edits = 0

  function Probe({ scope }: { scope: string }) {
    const ref = useRef<HTMLDivElement>(null)
    const { menu } = useComposerBotMentions(ref, () => edits++, scope, only)

    return (
      <>
        <div contentEditable ref={ref} />
        {menu}
      </>
    )
  }

  const press = (target: Element, key: string) =>
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))

  document.body.append(host)
  try {
    await act(() => root.render(<Probe scope="first" />))
    const editor = host.querySelector<HTMLElement>('[contenteditable]')!
    const chip = botMentionChip('b1', 'Pesquisa')
    const other = botMentionChip('b1', 'Pesquisa')

    editor.append(chip, ' and ', other)
    chip.focus()
    assert.equal(document.activeElement, chip)
    await act(() => {
      press(chip, 'Enter')
    })
    const menu = document.body.querySelector('[role="menu"]')

    assert.ok(menu)
    assert.equal(chip.getAttribute('aria-expanded'), 'true')
    assert.match(menu.textContent ?? '', /Mention mode.*Wake Bot.*Reference only/)
    await act(() => {
      press(document.activeElement ?? menu, 'Escape')
    })
    assert.equal(chip.getAttribute('aria-expanded'), 'false')
    assert.equal(document.activeElement, editor)
    assert.equal(window.getSelection()?.getRangeAt(0).startOffset, 1)
    await act(() => {
      press(chip, ' ')
    })
    const reference = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
      (item) => item.textContent === 'Reference only',
    )

    assert.ok(reference)
    await act(() => reference.click())
    assert.equal(botChipOf(chip)?.mode, 'reference')
    assert.equal(botChipOf(other)?.mode, 'wake')
    assert.equal(edits, 1)
    assert.equal(editor.textContent, '@Pesquisa and @Pesquisa')
    await act(() => {
      press(chip, 'Enter')
    })
    await act(() => root.render(<Probe scope="other" />))
    assert.equal(chip.getAttribute('aria-expanded'), 'false')
    assert.equal(document.body.querySelector('[role="menu"]'), null)
    await act(() => {
      press(chip, 'Enter')
    })
    await act(async () => {
      chip.remove()
      await dom.happyDOM.whenAsyncComplete()
    })
    assert.equal(document.body.querySelector('[role="menu"]'), null)
  } finally {
    await act(() => root.unmount())
    host.remove()
  }
})

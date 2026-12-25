// The call button looks its conversation up on every render of the composer: going through the
// whole page for it slowed each piece of a reply in a long conversation (MEP-1984).
import { expect, test } from 'bun:test'
import { Window } from 'happy-dom'

import { composerSession } from './composerSession'

const { document } = new Window({ url: 'https://mexerica.local' })

const editorIn = (html: string) => {
  document.body.innerHTML = html

  return document.querySelector('#editor') as unknown as HTMLElement
}

test('the call button finds the conversation marked nearest around its editor', () => {
  const editor = editorIn(`
    <div data-mexerica-live-call="outer"></div>
    <section>
      <div><p data-mexerica-live-call="inside a message"></p></div>
      <div data-mexerica-live-call="mine"></div>
      <form><div id="editor"></div></form>
    </section>`)

  expect(composerSession(editor)).toBe('mine')
})

test('a mark with no conversation yet stops the search', () => {
  const editor = editorIn(`
    <div data-mexerica-live-call="outer"></div>
    <section><div data-mexerica-live-call=""></div><div><div id="editor"></div></div></section>`)

  expect(composerSession(editor)).toBeNull()
})

test('it never goes through the messages', () => {
  const editor = editorIn(`
    <section>
      <div id="messages"><p>one</p></div>
      <div data-mexerica-live-call="mine"></div>
      <div><div id="editor"></div></div>
    </section>`)
  const refuse = () => {
    throw new Error('searched the page')
  }

  for (let el = editor.parentElement; el; el = el.parentElement)
    Object.assign(el, { querySelector: refuse, querySelectorAll: refuse })
  expect(composerSession(editor)).toBe('mine')
})

test('nothing marked, or no editor yet, is no conversation', () => {
  expect(composerSession(editorIn('<div><div id="editor"></div></div>'))).toBeNull()
  expect(composerSession(null)).toBeNull()
})

import assert from 'node:assert/strict'

import { afterEach, spyOn, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useEffect, useRef, useState } from 'react'

import { newFile } from './answerFile'
import { orderAnswerFiles } from './photoText'

import type { AnswerFile } from './answerFile'

const dom = new Window()

Object.assign(dom, { api: { readImageAttachment: async () => null } })
for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const { createRoot } = await import('react-dom/client')
const { AnswerPhotoInput } = await import('./AnswerPhotoInput')

const container = dom.document.createElement('div')
const other = dom.document.createElement('input')

dom.document.body.append(container, other)
let root: ReturnType<typeof createRoot>
let attach: (count?: number) => Promise<void>
let answer: () => string

function Field() {
  const field = useRef<HTMLDivElement>(null)
  const [text, setText] = useState('')
  const [files, setFiles] = useState<AnswerFile[]>([])

  useEffect(() => {
    answer = () => orderAnswerFiles(text, files).text
  })

  return (
    <AnswerPhotoInput
      field={field}
      text={text}
      label="Your answer"
      photos={{
        index: 0,
        files,
        remove: () => {},
        paste: () => {
          const saved = Promise.withResolvers<AnswerFile[]>()

          attach = (count = 1) =>
            act(async () => {
              const added = Array.from({ length: count }, (_, at) => newFile(0, `${at}.png`, true))

              setFiles((now) => [...now, ...added])
              saved.resolve(added)
            })

          return saved.promise
        },
      }}
      onText={setText}
      onKeyDown={() => {}}
    />
  )
}

const editor = () =>
  container.querySelector<InstanceType<typeof dom.HTMLElement>>('[role=textbox]')!
/** Types where the caret is, as the browser does. */
const type = (words: string) =>
  act(async () => {
    const range = dom.getSelection()!.getRangeAt(0)
    const node = dom.document.createTextNode(words)

    range.insertNode(node)
    caretAt(node, words.length)
    editor().dispatchEvent(new dom.Event('input', { bubbles: true }))
  })

function caretAt(node: InstanceType<typeof dom.Node>, offset: number) {
  dom.getSelection()!.collapse(node, offset)
}

const paste = () =>
  act(async () => {
    const event = new dom.Event('paste', { bubbles: true, cancelable: true })

    Object.assign(event, { clipboardData: { getData: () => '' } })
    editor().dispatchEvent(event)
  })

async function write(words: string) {
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => root.render(<Field />))
  editor().focus()
  caretAt(editor(), 0)
  await type(words)
}

afterEach(async () => {
  await act(async () => root.unmount())
})

test('what is typed after pasting a photo comes after it', async () => {
  await write('use the cut from')
  await paste()
  await attach()
  await type(' and the color from')
  await paste()
  await attach(2)
  await type(' too')
  assert.equal(answer(), 'use the cut from [Image #1] and the color from [Image #2] [Image #3] too')
})

test('a caret moved while the photo was on its way stays where it is', async () => {
  await write('cut')
  await paste()
  await type(' then')
  await attach()
  await type(' more')
  assert.equal(answer(), 'cut [Image #1] then more')
  await paste()
  await act(async () => caretAt(editor(), 0))
  await attach()
  await type('first ')
  assert.equal(answer(), 'first cut [Image #1] then more [Image #2]')
})

test('a photo that arrives with the caret in another field does not take it back', async () => {
  await write('cut')
  await paste()
  other.focus()
  const selection = dom.getSelection()!
  const placed = spyOn(selection, 'addRange')

  await attach()
  // In a browser, a caret placed in the editor brings the focus with it.
  assert.equal(placed.mock.calls.length, 0)
  placed.mockRestore()
})

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { holdClipboard, holdClipboardCount } from './copy-transfer-clipboard.ts'

type Content = Record<string, string>

function fakeClipboard(content: Content) {
  const reads: string[] = []
  let current = content

  return {
    reads,
    set: (next: Content) => {
      current = next
    },
    read: async () => [
      {
        types: Object.keys(current),
        getType: async (type: string) => {
          reads.push(type)

          return new Blob([current[type] ?? ''])
        },
      },
    ],
  }
}

const PNG = 'image/png'
const TEXT = 'text/plain'
const HTML = 'text/html'
const FILES = 'text/uri-list'
const RAW = 'electron application/osclipboard;format="private"'
const FIND = 'electron application/findtext'

test('text, formatting, pictures and files copied later count as a change', async () => {
  for (const [before, after] of [
    [{ [TEXT]: 'old' }, { [TEXT]: 'new' }],
    [
      { [TEXT]: 'same', [HTML]: 'same' },
      { [TEXT]: 'same', [HTML]: '<b>same</b>' },
    ],
    [{ [PNG]: 'picture A' }, { [PNG]: 'picture B' }],
    [
      { [HTML]: '<img>', [PNG]: 'picture A' },
      { [HTML]: '<img>', [PNG]: 'picture B' },
    ],
    [{ [FILES]: 'file:///a' }, { [FILES]: 'file:///b' }],
    [{ [TEXT]: 'old' }, { [PNG]: 'picture' }],
    [{ [RAW]: '' }, { [TEXT]: 'new' }],
    [{}, { [TEXT]: 'new' }],
    [{ [TEXT]: 'old' }, {}],
  ] satisfies [Content, Content][]) {
    const clipboard = fakeClipboard(before)
    const state = holdClipboard(clipboard)

    await new Promise(setImmediate)
    clipboard.set(after)
    assert.equal(await state(), 'changed')
  }
})

test('an untouched clipboard stays the same, and a search does not count as a copy', async () => {
  const contents: Content[] = [
    {},
    { [TEXT]: 'text' },
    { [PNG]: 'picture' },
    { [FILES]: 'file:///a', [TEXT]: 'a', [PNG]: 'icon' },
  ]

  for (const content of contents) {
    const clipboard = fakeClipboard(content)
    const state = holdClipboard(clipboard)

    await new Promise(setImmediate)
    clipboard.set({ ...content, [FIND]: 'searched' })
    assert.equal(await state(), 'same')
  }
})

test('a picture is read only when nothing cheaper identifies the copy', async () => {
  const sheet = fakeClipboard({ [TEXT]: 'cells', [HTML]: '<table>', [PNG]: 'huge', [RAW]: 'x' })

  assert.equal(await holdClipboard(sheet)(), 'same')
  assert.deepEqual(sheet.reads, [TEXT, HTML, TEXT, HTML])

  const picture = fakeClipboard({ [PNG]: 'huge' })
  const state = holdClipboard(picture)

  await new Promise(setImmediate)
  picture.set({ [TEXT]: 'new' })
  assert.equal(await state(), 'changed')
  assert.deepEqual(picture.reads, [PNG])
})

test('content only in another program’s own format does not block the copy', async () => {
  assert.equal(await holdClipboard(fakeClipboard({ [RAW]: 'private' }))(), 'same')
  assert.equal(await holdClipboard(fakeClipboard({ [TEXT]: '' }))(), 'same')
})

test('a clipboard that cannot be read is unknown, never the same', async () => {
  assert.equal(
    await holdClipboard({ read: () => Promise.reject(new Error('Denied')) })(),
    'unknown',
  )
  assert.equal(await holdClipboard({ read: () => new Promise(() => {}) }, 5)(), 'unknown')

  const { read } = fakeClipboard({ [TEXT]: 'text' })
  let calls = 0
  const state = holdClipboard({
    read: () => (++calls === 1 ? read() : Promise.reject(new Error('Busy'))),
  })

  assert.equal(await state(), 'unknown')
})

test('a system that counts clipboard changes needs no reading', async () => {
  let count = 7
  const state = holdClipboardCount(() => count)

  assert.equal(await state(), 'same')
  count++
  assert.equal(await state(), 'changed')
})

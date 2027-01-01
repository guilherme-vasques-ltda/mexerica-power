import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'

import { backUp, openWork, receive } from './EditorDraft.ts'

import type { DriveDoc } from './contract'

const head = {
  id: 'doc',
  title: 'Title',
  folder: '',
  template: false,
  content: 'one',
  version: 1,
  canEdit: true,
  archived: false,
} as DriveDoc
const next = (version: number, content: string) => ({ ...head, version, content })
const typed = (content: string) => ({
  ...openWork(head),
  draft: { ...openWork(head).draft, content },
})

function storage(limit = Infinity) {
  const items = new Map<string, string>()

  Object.assign(globalThis, {
    window: {
      sessionStorage: {
        getItem: (key: string) => items.get(key) ?? null,
        removeItem: (key: string) => items.delete(key),
        setItem: (key: string, value: string) => {
          if (value.length > limit) throw new Error('QuotaExceededError')
          items.set(key, value)
        },
      },
    },
  })

  return items
}

afterEach(() => Reflect.deleteProperty(globalThis, 'window'))

test('the starting text stays across changes from elsewhere', () => {
  const work = receive(receive(typed('mine'), next(2, 'two')), next(3, 'three'))

  assert.equal(work.base?.content, 'one')
  assert.equal(work.conflict, true)
})

test('after our own save, newer typing starts from what was saved', () => {
  const sent = typed('sent').draft

  assert.equal(receive(typed('more'), next(2, 'sent'), sent).base?.content, 'sent')
})

test('the backup keeps the starting text, and drops it when it does not fit', () => {
  storage()
  backUp('key', typed('mine'))
  assert.equal(openWork(next(2, 'two'), 'key').base?.content, 'one')
  const items = storage(110)

  backUp('key', typed('mine'))
  assert.equal(items.size, 1)
  assert.equal(openWork(head, 'key').draft.content, 'mine')
  assert.equal(openWork(head, 'key').base, undefined)
})

test('the text left when the app closed comes back with its starting text', () => {
  const disk = new Map([['mexerica.unsavedTextOwner.v1', 'ana']])

  Object.assign(globalThis, {
    localStorage: {
      get length() {
        return disk.size
      },
      key: (index: number) => [...disk.keys()][index] ?? null,
      getItem: (key: string) => disk.get(key) ?? null,
      removeItem: (key: string) => disk.delete(key),
      setItem: (key: string, value: string) => {
        if (value.length > 230) throw new Error('QuotaExceededError')
        disk.set(key, value)
      },
    },
  })
  storage()
  backUp('key', typed('mine'))
  storage()
  assert.equal(openWork(next(2, 'two'), 'key').base?.content, 'one')
  backUp('key', typed('mine, now too long to fit with its starting text beside it'))
  storage()
  assert.match(openWork(head, 'key').draft.content, /^mine, now/)
  assert.equal(openWork(head, 'key').base, undefined)
  Reflect.deleteProperty(globalThis, 'localStorage')
})

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { opensRow } from './rowClick.ts'

type FakeEl = {
  parent: FakeEl | null
  tags: string[]
  closest: (selector: string) => FakeEl | null
  contains: (other: FakeEl) => boolean
}

/** A stand-in for a DOM element: `closest` and `contains` walk the parent chain. */
function el(tags: string[], parent: FakeEl | null = null): FakeEl {
  const self: FakeEl = {
    parent,
    tags,
    closest(selector) {
      const wanted = new Set(selector.split(',').map((s) => s.trim()))

      for (let node: FakeEl | null = self; node; node = node.parent) {
        if (node.tags.some((tag) => wanted.has(tag))) return node
      }

      return null
    },
    contains(other) {
      for (let node: FakeEl | null = other; node; node = node.parent) {
        if (node === self) return true
      }

      return false
    },
  }

  return self
}

test('a click on plain text in the row opens it', () => {
  const row = el(['tr'])
  const cell = el(['td'], row)

  assert.equal(opensRow(cell as never, row as never, ''), true)
})

test('a click on a button, link or checkbox inside the row does not', () => {
  const row = el(['tr'])
  const cell = el(['td'], row)

  for (const tag of ['button', 'a', 'input', '[role="checkbox"]', '[role="menuitem"]']) {
    const control = el([tag], cell)
    const icon = el(['svg'], control)

    assert.equal(opensRow(icon as never, row as never, ''), false, tag)
  }
})

test('selecting text in the row does not open it', () => {
  const row = el(['tr'])
  const cell = el(['td'], row)

  assert.equal(opensRow(cell as never, row as never, 'apple-design'), false)
})

test('a control around the table, outside the row, does not block it', () => {
  const dialog = el(['[role="button"]'])
  const row = el(['tr'], dialog)
  const cell = el(['td'], row)

  assert.equal(opensRow(cell as never, row as never, null), true)
})

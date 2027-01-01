import assert from 'node:assert/strict'
import { test } from 'node:test'

import { LABEL_HEIGHT, mapLayout } from './map-layout.ts'

import type { WikiPage } from '../../../../shared/mexerica/project-wiki.ts'

function page(id: string, parent?: string): WikiPage {
  return {
    id,
    ...(parent ? { parent } : {}),
    title: id,
    about: id,
    depends: [],
    related: [],
    sources: [{ kind: 'project' }],
    changedAt: '2026-12-20T12:00:00.000Z',
  }
}

/** A book of `count` pages: eight chapters, each with pages and grandchildren. */
function book(count: number): WikiPage[] {
  const out: WikiPage[] = []
  const chapters = Math.min(8, count)

  for (let c = 0; c < chapters; c++) out.push(page(`cap${c + 1}`))

  for (let i = chapters; i < count; i++) {
    const chapter = `cap${((i - chapters) % chapters) + 1}`
    const grandchild = i >= 20 && (i - chapters) % 7 === 0
    const parent = grandchild ? `${chapter}-p${i - chapters}` : chapter

    out.push(page(`${chapter}-p${i}`, parent))
  }

  return out
}

function boxes(layout: ReturnType<typeof mapLayout>) {
  return layout.nodes.map((node) => ({
    id: node.page.id,
    side: node.side,
    top: node.y - LABEL_HEIGHT / 2,
    bottom: node.y + LABEL_HEIGHT / 2,
  }))
}

for (const count of [5, 12, 55, 80]) {
  test(`map layout of ${count} pages never puts a label over another`, () => {
    const layout = mapLayout(book(count), 1360)
    const list = boxes(layout)

    assert.equal(list.length, count)
    assert.equal(layout.W >= 920, true)
    assert.equal(layout.lx >= 0, true)
    assert.equal(layout.rx <= layout.W, true)
    for (const side of [-1, 1]) {
      const rows = list.filter((item) => item.side === side).sort((a, b) => a.top - b.top)

      for (let i = 0; i < rows.length; i++) {
        assert.equal(rows[i].top >= 0, true, `${rows[i].id} starts inside the map`)
        assert.equal(rows[i].bottom <= layout.H, true, `${rows[i].id} ends inside the map`)
        if (i > 0)
          assert.equal(
            rows[i].top >= rows[i - 1].bottom,
            true,
            `label of ${rows[i].id} lands on ${rows[i - 1].id}`,
          )
      }
      for (const node of layout.nodes.filter((item) => item.side === side)) {
        assert.equal(Math.abs(node.px - layout.cx) <= layout.rad + 0.01, true)
        assert.equal(Math.abs(node.py - layout.cy) <= layout.rad + 0.01, true)
      }
    }
    for (const node of layout.nodes.filter((item) => item.side === -1))
      assert.equal(node.px < layout.cx, true, 'left labels sit left of the wheel')
    for (const node of layout.nodes.filter((item) => item.side === 1))
      assert.equal(node.px > layout.cx, true, 'right labels sit right of the wheel')
    assert.equal(layout.segs.length, Math.min(8, count))
    assert.equal(layout.segs.reduce((sum, seg) => sum + seg.a1 - seg.a0, 0) > 0, true)
  })
}

test('right to left mirrors the whole map and swaps the label sides', () => {
  const pages = book(12)
  const ltr = mapLayout(pages, 1200)
  const rtl = mapLayout(pages, 1200, true)

  assert.equal(rtl.W, ltr.W)
  assert.equal(rtl.H, ltr.H)
  assert.equal(rtl.cx, ltr.cx)
  for (const node of ltr.nodes) {
    const other = rtl.nodes.find((item) => item.page.id === node.page.id)

    assert.ok(other)
    assert.equal(other.side, -node.side)
    assert.equal(Math.abs(other.px - (2 * ltr.cx - node.px)) < 0.000001, true)
    assert.equal(other.py, node.py)
    assert.equal(other.y, node.y)
  }
  for (const seg of ltr.segs) {
    const other = rtl.segs.find((item) => item.chapter.id === seg.chapter.id)

    assert.ok(other)
    assert.equal(other.side, -seg.side)
  }
})

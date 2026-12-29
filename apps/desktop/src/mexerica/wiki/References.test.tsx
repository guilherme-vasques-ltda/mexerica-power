import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { ReferenceSummary } from './References'
import { needsReview, reverseLinks, matches } from './links'
import type { Item } from './links'

function entry(id: string, revision = 1): Item<number> {
  return {
    id,
    revision,
    title: 'Devolução ' + id,
    caption: 'A',
    updatedAt: '2026-10-01',
    references: [],
    reviewable: true,
  }
}
test('accent-free lookup keeps incoming citations outside the current filter and deduplicates cycles', () => {
  const rows = Array.from({ length: 48 }, (_, i) => entry(String(i)))
  const last = rows[47]!

  for (const row of rows.slice(0, 6))
    row.references = [
      { id: last.id, revision: 1 },
      { id: last.id, revision: 1 },
    ]
  last.references = [{ id: '0', revision: 1 }]
  expect(rows.filter((r) => matches(r.title, ' DeVoLUCAO 47 '))).toEqual([last])
  const back = reverseLinks(rows).get(last.id)!

  expect(back).toHaveLength(6)
  const html = renderToStaticMarkup(<ReferenceSummary source={last} items={rows} back={back} />)

  expect(html).toContain('Devolução 3')
  expect(html).not.toContain('Devolução 4')
  expect(needsReview(last, rows)).toBe(false)
  expect(needsReview(last, [entry('0', 2)])).toBe(true)
  expect(needsReview(last, [])).toBe(false)
  expect(needsReview(last, [{ ...entry('0', 2), reviewable: false }])).toBe(false)
})
test('reviewing a page is only offered for the selection open for reading', () => {
  const source = { ...entry('a'), references: [{ id: 'b', revision: 1 }] }
  const props = { source, items: [entry('b', 2)], back: [], confirm: () => {}, open: () => {} }
  const html = (reviewed?: string) =>
    renderToStaticMarkup(<ReferenceSummary {...props} reviewed={reviewed} />)

  expect(html('a')).toEqual(html())
  expect(html('b').split('<button')).toHaveLength(3)
  expect(html().split('<button')).toHaveLength(2)
})

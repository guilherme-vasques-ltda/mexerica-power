import { expect, test } from 'bun:test'

import { collectPdfPages } from './pdf-text'
import { bestPage, PAGE_BREAK } from './snippet'

test('a failed sixth page leaves a slot, and a blank seventh is not a failure', async () => {
  const result = await collectPdfPages(8, 300, 64000, async (number) => {
    if (number === 6) throw new Error('must not be retained')
    if (number === 7) return ''

    return number === 8 ? 'Clausula final' : 'Texto da pagina'
  })

  expect(result.missingPages).toEqual([6])
  expect(result.partial).toBe(true)
  expect(result.pages).toHaveLength(8)
  expect(bestPage(result.pages.join(PAGE_BREAK), ['clausula'])).toEqual({
    page: 8,
    text: 'Clausula final',
  })
  expect(JSON.stringify(result)).not.toContain('must not')
})
test('page limits are not failures, failure consumes no character budget and input cannot inject page breaks', async () => {
  const result = await collectPdfPages(20, 3, 5, async (n) => {
    if (n === 1) throw new Error('test page unavailable')

    return 'ab\fdef'
  })

  expect(result).toEqual({ pages: ['', 'ab de'], partial: true, missingPages: [1] })
  const cut = await collectPdfPages(4, 2, 10, async () => 'x')

  expect(cut).toEqual({ pages: ['x', 'x'], partial: true })
})

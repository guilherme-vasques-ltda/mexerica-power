import { expect, test } from 'bun:test'
import { comparable, judge, windows } from './policy'
import type { PublishedPage } from '../gateway'

const at = 2_000_000_000
const page = (id: string, updated = at): PublishedPage => ({
  id,
  slug: id,
  source: id,
  title: id,
  bytes: 10,
  visibility: 'link',
  version: 3,
  updated,
})
const target = page('target')
const controls = ['a', 'b', 'c'].map((id) => page(id, at - 28 * 86_400))
const current = [target, ...controls].map((row) => [row.id, row] as const)
const entries = controls.map(({ id }) => ({ id, before: 100, after: 110 }))
const end = windows(at, 14).end

test('windows are equal and the controls must precede even the 28-day baseline', () => {
  for (const day of [14, 28] as const) {
    const range = windows(at, day)

    expect(at - range.start).toBe(day * 86_400)
    expect(range.end - at).toBe(day * 86_400)
  }
  expect(comparable(controls[0]!, target, end)).toBe(true)
  expect(comparable(page('recent', at - 27 * 86_400), target, end)).toBe(false)
})

test('only an improvement beyond the comparison group counts, in the chosen direction', () => {
  const assess = (after: number, direction: 'higher' | 'lower' = 'higher') =>
    judge(
      target,
      controls,
      new Map(current),
      14,
      true,
      direction,
      { before: 100, after },
      entries,
      end,
    )

  expect(assess(110).state).toBe('no_improvement')
  const improved = assess(120)

  expect(improved).toMatchObject({ state: 'improved', targetChange: 0.2 })
  expect(improved.controlChange).toBeCloseTo(0.1)
  expect(assess(0, 'lower').state).toBe('improved')
})

test('missing and zero baseline, incomplete windows, and changed controls withhold an unsafe conclusion', () => {
  const pages = new Map(current)
  const assess = (before: number | null, after: number | null, full = true) =>
    judge(target, controls, pages, 14, full, 'higher', { before, after }, entries, end)

  expect(assess(0, 120).state).toBe('insufficient')
  expect(assess(null, 120).state).toBe('insufficient')
  expect(assess(100, null).state).toBe('insufficient')
  expect(assess(100, 120, false).state).toBe('insufficient')
  pages.set('a', { ...controls[0]!, version: 4 })
  expect(assess(100, 120)).toMatchObject({ state: 'improved', used: ['b', 'c'], excluded: ['a'] })
  pages.set('b', { ...controls[1]!, visibility: 'private' })
  expect(assess(100, 120).state).toBe('insufficient')
  pages.set('target', { ...target, version: 4 })
  expect(assess(100, 120).state).toBe('page_changed')
})

import { expect, test } from 'bun:test'

import { AppError } from '@/lib/errors'

import { parseNotifyMode } from './mode'
import { newsOnlyFields } from './view'

test('only the two modes are accepted, and leaving it out changes nothing', () => {
  expect(parseNotifyMode(undefined)).toBeUndefined()
  expect(parseNotifyMode('news')).toBe('news')
  for (const value of ['never', null, true, ''])
    expect(() => parseNotifyMode(value)).toThrow(AppError)
})

test('an automation without the switch reads as always, and the reason is only its owner’s', () => {
  const run = { id: 'a', at: new Date(0), result: 'no-news' as const, reason: 'Nada novo.' }

  expect(newsOnlyFields({}, true)).toEqual({ notifyMode: 'always' })
  expect(newsOnlyFields({ notifyMode: 'news', newsRuns: [run] }, true).newsRuns).toEqual([run])
  expect(newsOnlyFields({ notifyMode: 'news', newsRuns: [run] }, false).newsRuns).toEqual([
    { id: 'a', at: run.at, result: 'no-news' },
  ])
})

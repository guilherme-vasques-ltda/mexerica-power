import { expect, test } from 'bun:test'

import { cursorOf, outlookSearch, placeAfter } from './outlook-search'

const codeOf = (q: string) => {
  try {
    outlookSearch(q)

    return 'ok'
  } catch (error) {
    return (error as { code?: string }).code
  }
}

test('without a search the newest come first', () => {
  expect(outlookSearch(undefined)).toEqual({ query: { $orderby: 'receivedDateTime desc' } })
})

test('words and people go in the search, never next to a filter or an order', () => {
  expect(outlookSearch('from:bia subject:"Q3 report" budget after:2026/12/01').query).toEqual({
    $search: '"from:bia AND subject:Q3 AND subject:report AND budget AND received>=12/01/2026"',
  })
})

test('dates, read and files alone are a filter, which starts with what it is sorted by', () => {
  expect(outlookSearch('is:unread has:attachment before:2026/12/24').query).toEqual({
    $orderby: 'receivedDateTime desc',
    $filter:
      'receivedDateTime ge 1970-01-01T00:00:00Z and receivedDateTime lt 2026-12-24T00:00:00Z and hasAttachments eq true and isRead eq false',
  })
})

test('read and starred next to words are checked on what was found', () => {
  const { query, keep } = outlookSearch('plan is:unread is:starred')

  expect(query).toEqual({ $search: '"plan"' })
  expect(keep!({ id: 'a', isRead: false, flag: { flagStatus: 'flagged' } })).toBe(true)
  expect(keep!({ id: 'a', isRead: true, flag: { flagStatus: 'flagged' } })).toBe(false)
  expect(keep!({ id: 'a', isRead: false })).toBe(false)
})

test('nothing typed becomes an operator of Outlook', () => {
  expect(outlookSearch(String.raw`a" OR (x:y) -not \ body:z*`).query.$search).toBe(
    '"a AND or AND x AND y AND not AND body AND z"',
  )
})

test('a search Outlook cannot do is said, not guessed', () => {
  for (const q of ['label:work', 'older_than:2d', '-from:bia', '()'])
    expect([q, codeOf(q)]).toEqual([q, 'mail_search_unsupported'])
})

test('only the place of the next page is kept from the address Microsoft gives', () => {
  const next = 'https://evil.example.com/me/other?$top=9&$select=body&$skiptoken=a%2Bb&$skip=25'

  expect(placeAfter(cursorOf(next)!)).toEqual({ $skip: '25', $skiptoken: 'a+b' })
  expect(placeAfter('$select=body&$top=999')).toEqual({})
  expect(cursorOf(undefined)).toBeNull()
})

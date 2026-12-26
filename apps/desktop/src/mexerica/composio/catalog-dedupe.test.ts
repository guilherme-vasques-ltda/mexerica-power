import assert from 'node:assert/strict'
import { test } from 'node:test'

import { googleSlugOf, nativeKeyOf, replacedByOfficial } from './catalog-dedupe.ts'

test('a catalog service the grid already has a card for maps to that card', () => {
  assert.equal(nativeKeyOf('slack'), 'slack')
  assert.equal(nativeKeyOf('github'), 'github')
  assert.equal(nativeKeyOf('notion'), 'notion')
  assert.equal(nativeKeyOf('gmail'), 'gmail')
  assert.equal(nativeKeyOf('googlecalendar'), 'google-calendar')
  assert.equal(nativeKeyOf('googledrive'), 'google-drive')
})

test('the rest of the catalog has no native card', () => {
  assert.equal(nativeKeyOf('googlesheets', new Set(['googlesheets'])), null)
  assert.equal(nativeKeyOf('hubspot'), null)
  assert.equal(nativeKeyOf('toString'), null)
  assert.equal(nativeKeyOf('__proto__'), null)
})

test('each direct Google account has its catalog slug; GitHub and Linear have none', () => {
  assert.equal(googleSlugOf('gmail'), 'gmail')
  assert.equal(googleSlugOf('google-calendar'), 'googlecalendar')
  assert.equal(googleSlugOf('google-drive'), 'googledrive')
  assert.equal(googleSlugOf('github'), null)
  assert.equal(googleSlugOf('linear'), null)
})

test('an official connector takes over its Mexerica Plugins card only while it is offered', () => {
  const official = (id: string, available: boolean) => [{ id, available }]

  assert.deepEqual([...replacedByOfficial(official('trello', true))], ['trello'])
  assert.deepEqual([...replacedByOfficial(official('trello', false))], [])
  assert.deepEqual([...replacedByOfficial(official('higgsfield', true))], [])
  for (const id of [
    'basecamp',
    'bitbucket',
    'mailchimp',
    'monday',
    'granola',
    'cal',
    'tally',
    'beehiiv',
  ])
    assert.deepEqual([...replacedByOfficial(official(id, true))], [], id)
  assert.deepEqual([...replacedByOfficial([])], [])
})

test('Confluence gives way to its official card only while that is offered', () => {
  assert.equal(nativeKeyOf('confluence'), 'confluence')
  assert.equal(nativeKeyOf('confluence', new Set(['confluence'])), null)
})

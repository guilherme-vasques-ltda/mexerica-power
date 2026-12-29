import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  nativeKeyOf,
  offersBothWays,
  personalSlugOf,
  replacedByOfficial,
} from './catalog-dedupe.ts'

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
  assert.equal(personalSlugOf('gmail'), 'gmail')
  assert.equal(personalSlugOf('google-calendar'), 'googlecalendar')
  assert.equal(personalSlugOf('google-drive'), 'googledrive')
  assert.equal(personalSlugOf('github'), null)
  assert.equal(personalSlugOf('linear'), null)
})

test('a personal Microsoft account and its catalog service are the same card', () => {
  for (const [provider, slug] of [
    ['outlook', 'outlook'],
    ['onedrive', 'one_drive'],
    ['microsoft-teams', 'microsoft_teams'],
  ] as const) {
    assert.equal(personalSlugOf(provider), slug)
    assert.equal(nativeKeyOf(slug), provider)
  }
  assert.equal(personalSlugOf('outlook-calendar'), null)
})

test('an official connector that keeps Mexerica Plugins beside it gives way when not offered', () => {
  for (const slug of ['basecamp', 'bitbucket', 'cal', 'googlesheets', 'mailchimp', 'monday']) {
    assert.ok(offersBothWays(slug), slug)
    assert.equal(nativeKeyOf(slug), slug)
    assert.equal(nativeKeyOf(slug, new Set([slug])), null)
  }
  assert.ok(!offersBothWays('confluence'))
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

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadAllLocalesForTest } from '../../i18n/loadAllLocalesForTest.ts'

import { categoryOf, categoryOrder, categoryText, serverCategory } from './catalog-categories.ts'
import { catalogServiceText } from './catalog-text.ts'

import type { CatalogAuthState } from './contract.ts'

const MESSAGES = loadAllLocalesForTest()
const translated = (text: string) =>
  Object.entries(MESSAGES).every(([, messages]) => Object.hasOwn(messages, text))

test('the common services get our own words, translated in every language', () => {
  for (const slug of ['googlesheets', 'outlook', 'hubspot', 'zoom', 'gmail', 'notion']) {
    const text = catalogServiceText({ slug, authState: 'composio_managed' })

    assert.ok(translated(text), `${slug}: "${text}" is missing a translation`)
  }
})

test('a service we have no words for gets its category line or nothing, never its English text', () => {
  const states: CatalogAuthState[] = ['composio_managed', 'personal_key']

  for (const authState of states) {
    assert.equal(catalogServiceText({ slug: 'someservice', authState }), '')
    const text = catalogServiceText({ slug: 'pipedrive2', authState })

    assert.equal(text, '')
  }
  const filed = catalogServiceText({ slug: 'miro', authState: 'composio_managed' })

  assert.equal(filed, 'Designs and images.')
  assert.ok(translated(filed))
  const pending = catalogServiceText({ slug: 'someservice', authState: 'needs_setup' })

  assert.ok(translated(pending), `"${pending}" is missing a translation`)
  assert.notEqual(pending, '')
})

test('a service with its own description shows it, and our own words still win', () => {
  const description = 'Chirp is a social network.'

  assert.equal(
    catalogServiceText({
      slug: 'chirp',
      authState: 'composio_managed',
      category: 'social',
      description,
    }),
    description,
  )
  assert.equal(
    catalogServiceText({
      slug: 'chirp',
      authState: 'composio_managed',
      category: 'social',
      description: ' ',
    }),
    'Social networks and posts.',
  )
  assert.equal(
    catalogServiceText({
      slug: 'hubspot',
      authState: 'composio_managed',
      description: 'HubSpot is a CRM.',
    }),
    'Contacts, deals and marketing.',
  )
})

test('the big social networks file under social and get our own words, in every language', () => {
  for (const slug of [
    'instagram',
    'facebook',
    'linkedin',
    'twitter',
    'tiktok',
    'youtube',
    'pinterest',
    'threads',
    'reddit',
  ]) {
    assert.equal(categoryOf(slug), 'social', slug)
    const text = catalogServiceText({ slug, authState: 'composio_managed' })

    assert.ok(text && translated(text), `${slug}: "${text}" is missing a translation`)
  }
})

test('every category line and category title is translated', () => {
  for (const slug of ['outlook', 'clickup', 'zoom', 'hubspot', 'brave_search', 'bitbucket']) {
    const text = categoryText(categoryOf(slug))

    assert.ok(text && translated(text), `${slug}: "${text}" is missing a translation`)
  }
  assert.ok(translated(categoryText(categoryOf('custom_pomar', 'yours')) ?? ''), 'own plugins line')
  const titles = categoryOrder([
    { id: 'project-management', title: 'Projects & tasks' },
    { id: 'document', title: 'Docs & knowledge' },
    { id: 'design', title: 'Design' },
  ])

  assert.deepEqual(
    titles.map(({ id }) => id),
    [
      'yours',
      'project-management',
      'meetings',
      'document',
      'sales',
      'finance',
      'design',
      'research',
      'media',
      'maps',
      'ai',
    ],
  )
  for (const { title } of titles.filter(
    ({ id }) => !['project-management', 'document', 'design'].includes(id),
  )) {
    assert.ok(translated(title), title)
  }
})

test('the server filing wins, the table is for a server that sends none, and every id has words', () => {
  assert.equal(serverCategory('social'), 'social')
  assert.equal(serverCategory('quantum'), null)
  assert.equal(serverCategory(42), null)
  assert.equal(categoryOf('hubspot', 'finance'), 'finance')
  assert.equal(categoryOf('hubspot'), 'sales')
  assert.equal(categoryOf('quantum'), null)
  for (const id of ['social', 'media', 'maps', 'finance', 'ai'] as const) {
    const text = categoryText(id)

    assert.ok(text && translated(text), `${id}: "${text}" is missing a translation`)
  }
  assert.equal(
    catalogServiceText({ slug: 'x', authState: 'composio_managed', category: 'maps' }),
    'Maps, places and weather.',
  )
})

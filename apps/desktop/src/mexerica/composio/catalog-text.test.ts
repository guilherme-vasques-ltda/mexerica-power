// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { englishText } from '../../i18n/languages.ts'
import { loadAllLocalesForTest } from '../../i18n/loadAllLocalesForTest.ts'

import { categoryOf, categoryOrder, serverCategory } from './catalog-categories.ts'
import { catalogServiceText } from './catalog-text.ts'

import type { CatalogAuthState } from './contract.ts'

const MESSAGES = loadAllLocalesForTest()
// The English label can differ from the stable key used by every other locale.
const translated = new Set(
  Object.keys(MESSAGES['pt-BR'])
    .filter((key) => Object.values(MESSAGES).every((messages) => Object.hasOwn(messages, key)))
    .map(englishText),
)

test('the common services get our own words, translated in every language', () => {
  for (const slug of ['googlesheets', 'outlook', 'hubspot', 'zoom', 'gmail', 'notion']) {
    const text = catalogServiceText({ slug, authState: 'composio_managed' })

    assert.ok(translated.has(text), `${slug}: "${text}" is missing a translation`)
  }
})

test('a service we have no words for says what its category is for, in every language', () => {
  const states: CatalogAuthState[] = ['composio_managed', 'personal_key']
  const categories = [
    ...['messaging', 'project-management', 'document', 'design', 'source-control'],
    ...['infrastructure', 'observability', 'databases', 'meetings', 'sales', 'research'],
    ...['social', 'media', 'maps', 'finance', 'ai', undefined],
  ]
  const lines = new Set<string>()

  for (const authState of states)
    for (const category of categories) {
      const text = catalogServiceText({ slug: 'someservice', authState, category }, 'pt-BR')

      assert.ok(
        text && translated.has(text),
        `${String(category)}: "${text}" is missing a translation`,
      )
      lines.add(text)
    }
  assert.equal(lines.size, categories.length)
  assert.equal(
    catalogServiceText({ slug: 'someservice', authState: 'composio_managed', category: 'design' }),
    'Designs and images.',
  )
  const pending = catalogServiceText({ slug: 'someservice', authState: 'needs_setup' })

  assert.ok(translated.has(pending), `"${pending}" is missing a translation`)
  assert.notEqual(pending, '')
})

test('the catalog description shows only in English; other languages keep their own words', () => {
  const chirp = {
    slug: 'chirp',
    authState: 'composio_managed' as const,
    description: 'Chirp is a social network.',
  }

  assert.equal(catalogServiceText(chirp, 'en'), 'Chirp is a social network.')
  const social = 'Social networks and posts.'

  assert.equal(catalogServiceText({ ...chirp, category: 'social' }, 'pt-BR'), social)
  assert.equal(catalogServiceText({ ...chirp, category: 'social' }, 'ja'), social)
  assert.equal(catalogServiceText({ ...chirp, category: 'social', description: ' ' }, 'en'), social)
  assert.equal(
    catalogServiceText({ ...chirp, slug: 'hubspot', description: 'HubSpot is a CRM.' }, 'en'),
    'Find and update contacts, companies and deals.',
  )
})

test('a service says what a Bot does in it, never the same line as its whole category', () => {
  for (const slug of [
    ...['miro', 'mural', 'zoom', 'dropbox', 'clickup', 'wrike', 'gong', 'harvest', 'zeplin'],
    ...['outlook', 'one_drive', 'microsoft_teams', 'basecamp', 'bitbucket', 'cal', 'mailchimp'],
    ...['monday', 'yandex', 'zoho_survey', 'stack_exchange', 'highlevel_location'],
  ]) {
    const text = catalogServiceText({ slug, authState: 'composio_managed' }, 'pt-BR')

    assert.ok(translated.has(text), `${slug}: "${text}" is missing a translation`)
    assert.notEqual(text, englishText('One more service your Bots can use.'), slug)
    assert.ok(text.split(' ').length >= 4 && text.length <= 64, `${slug}: "${text}"`)
  }
})

test('the most used catalog services get our own words, translated in every language', () => {
  for (const slug of [
    'metaads',
    'rafflys',
    'toneden',
    'typefully',
    'discord',
    'slack',
    'mailchimp',
    'sendgrid',
    'intercom',
    'zendesk',
    'freshdesk',
    'quickbooks',
    'xero',
    'typeform',
    'jotform',
    'supabase',
    'google_maps',
    'elevenlabs',
    'heygen',
    'linear',
    'jira',
    'asana',
    'trello',
    'googletasks',
    'productboard',
    'attio',
    'zoho',
    'gitlab',
    'excel',
    'onenote',
    'figma',
    'tavily',
  ]) {
    const text = catalogServiceText({
      slug,
      authState: 'composio_managed',
      description: 'English.',
    })

    assert.ok(
      text !== 'English.' && translated.has(text),
      `${slug}: "${text}" is missing a translation`,
    )
  }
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

    assert.ok(text && translated.has(text), `${slug}: "${text}" is missing a translation`)
  }
})

test('every category title is translated', () => {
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
    assert.ok(translated.has(title), title)
  }
})

test('the server filing wins, and the table is for a server that sends none', () => {
  assert.equal(serverCategory('social'), 'social')
  assert.equal(serverCategory('quantum'), null)
  assert.equal(serverCategory(42), null)
  assert.equal(categoryOf('hubspot', 'finance'), 'finance')
  assert.equal(categoryOf('hubspot'), 'sales')
  assert.equal(categoryOf('quantum'), null)
})

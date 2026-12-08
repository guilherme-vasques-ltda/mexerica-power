// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { loadAllLocalesForTest } from '../../i18n/loadAllLocalesForTest.ts'

import { categoryOf, categoryOrder, categoryText } from './catalog-categories.ts'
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

test('every category line and category title is translated', () => {
  for (const slug of ['outlook', 'clickup', 'zoom', 'hubspot', 'brave_search', 'bitbucket']) {
    const text = categoryText(categoryOf(slug))

    assert.ok(text && translated(text), `${slug}: "${text}" is missing a translation`)
  }
  const titles = categoryOrder([
    { id: 'project-management', title: 'Projects & tasks' },
    { id: 'document', title: 'Docs & knowledge' },
    { id: 'design', title: 'Design' },
  ])

  assert.deepEqual(
    titles.map(({ id }) => id),
    ['project-management', 'meetings', 'document', 'sales', 'design', 'research'],
  )
  for (const { title } of titles.slice(1)) assert.ok(translated(title), title)
})

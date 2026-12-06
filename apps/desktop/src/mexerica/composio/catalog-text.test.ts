import assert from 'node:assert/strict'
import { test } from 'node:test'

import { MESSAGES } from '../../i18n/index.ts'

import { catalogServiceText } from './catalog-text.ts'

import type { CatalogAuthState } from './contract.ts'

const translated = (text: string) =>
  Object.entries(MESSAGES).every(([, messages]) => Object.hasOwn(messages, text))

test('the common services get our own words, translated in every language', () => {
  for (const slug of ['googlesheets', 'outlook', 'hubspot', 'zoom', 'gmail', 'notion']) {
    const text = catalogServiceText({ slug, authState: 'composio_managed' })

    assert.ok(translated(text), `${slug}: "${text}" is missing a translation`)
  }
})

test('a service we have no words for falls back to how it connects, never its English text', () => {
  const states: CatalogAuthState[] = ['composio_managed', 'personal_key', 'needs_setup']

  for (const authState of states) {
    const service = {
      slug: 'someservice',
      authState,
      description: 'Someservice is a tool for teams.',
    }
    const text = catalogServiceText(service)

    assert.notEqual(text, service.description)
    assert.ok(translated(text), `${authState}: "${text}" is missing a translation`)
  }
})

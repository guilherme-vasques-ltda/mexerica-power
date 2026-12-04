// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import assert from 'node:assert/strict'
import test from 'node:test'

import { connectorSuggestions, matchingConnectorCategories } from './connector-suggestions.ts'

import type { AddIntegrationKey, CatalogCategory } from '../addIntegrationCatalog'

const item = (key: AddIntegrationKey, name: string) => ({
  key,
  name,
  description: '',
  haystack: `${name} ${key}`.toLowerCase(),
})

const catalog: CatalogCategory[] = [
  {
    id: 'infrastructure',
    title: 'Infrastructure',
    items: [item('hetzner', 'Hetzner Cloud'), item('aws', 'AWS')],
  },
  {
    id: 'source-control',
    title: 'Source control',
    items: [item('gitlab', 'GitLab'), item('github', 'GitHub')],
  },
]

const keys = (items: { key: string }[]) => items.map((i) => i.key)

test('an empty search suggests connectors not yet added, popular first', () => {
  assert.deepEqual(keys(connectorSuggestions('  ', new Set(), catalog)), [
    'github',
    'aws',
    'hetzner',
    'gitlab',
  ])
  assert.deepEqual(keys(connectorSuggestions('', new Set(['github']), catalog)), [
    'aws',
    'hetzner',
    'gitlab',
  ])
})

test('a typed search lists every match in catalog order, installed ones too', () => {
  assert.deepEqual(keys(connectorSuggestions('Git', new Set(['github']), catalog)), [
    'gitlab',
    'github',
  ])
  assert.deepEqual(keys(connectorSuggestions('git hub', new Set(), catalog)), ['github'])
  assert.deepEqual(keys(connectorSuggestions('nope', new Set(), catalog)), [])
})

test('the main connector cards and search exclude disabled connectors', () => {
  const cards = keys(matchingConnectorCategories([]).flatMap((category) => category.items))
  const installed = new Set(['supabase', 'vercel', 'github'])

  for (const provider of ['supabase', 'vercel']) {
    assert.ok(!cards.includes(provider))
    assert.deepEqual(connectorSuggestions(provider, installed), [])
  }
  assert.ok(cards.includes('figma'))
  assert.ok(keys(connectorSuggestions('figma', installed)).includes('figma'))
  assert.ok(keys(connectorSuggestions('', installed)).includes('gcp'))
  assert.ok(!keys(connectorSuggestions('', installed)).includes('aws'))
})

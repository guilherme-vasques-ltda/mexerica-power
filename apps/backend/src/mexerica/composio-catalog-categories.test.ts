import { expect, test } from 'bun:test'

import {
  catalogCategory,
  isMappedCategory,
  providerCategories,
} from './composio-catalog-categories'

import type { CatalogCategory } from './composio-catalog-categories'

const named = (...slugs: string[]) =>
  slugs.map((slug) => ({ name: slug.replaceAll('-', ' '), slug }))

test.each<[unknown, string, CatalogCategory]>([
  [named('team-chat', 'team-collaboration'), 'rocket_chat', 'messaging'],
  [named('social-media-accounts', 'marketing-automation'), 'linkedin', 'social'],
  [named('social-media-accounts', 'social-media-marketing'), 'reddit', 'social'],
  [named('places-&-weather'), 'weather_api', 'maps'],
  [named('video-&-audio'), 'vimeo', 'media'],
  [named('email'), 'fastmail', 'messaging'],
  [named('payment-processing', 'ecommerce'), 'paddle', 'finance'],
  [named('crm'), 'zoho_crm', 'sales'],
  [named('images-&-design'), 'pixelcut', 'design'],
  [named('developer-tools'), 'sourcehut', 'source-control'],
  [named('task-management'), 'ticktick', 'project-management'],
  [named('education'), 'classroom', 'research'],
  [['Developer Tools & DevOps', 'Video & Audio'], 'x', 'media'],
  [[{ id: 'crm', name: 'CRM' }], 'x', 'sales'],
  [named('ai-chatbots'), 'some_chatbot', 'ai'],
  [named('ai-chatbots', 'email'), 'perplexityai', 'ai'],
])('the categories %j of %s file it under %s', (raw, slug, expected) => {
  expect(catalogCategory(raw, slug)).toBe(expected)
})

test('a service in several categories takes the narrowest one, whatever their order', () => {
  expect(catalogCategory(named('developer-tools', 'ai-agents'), 'x')).toBe('ai')
  expect(catalogCategory(named('ai-agents', 'developer-tools'), 'x')).toBe('ai')
  expect(catalogCategory(named('productivity', 'scheduling-&-booking'), 'x')).toBe('meetings')
  expect(catalogCategory(named('analytics', 'accounting'), 'x')).toBe('finance')
})

test('a slug with a filing of our own keeps it, whatever the provider says', () => {
  expect(catalogCategory(named('video-&-audio'), 'youtube')).toBe('social')
  expect(catalogCategory(named('task-management'), 'googletasks')).toBe('project-management')
  expect(catalogCategory(named('scheduling-&-booking'), 'cal')).toBe('meetings')
  expect(catalogCategory([], 'google_maps')).toBe('maps')
  expect(catalogCategory(named('productivity', 'databases'), 'airtable')).toBe('document')
})

test('the big social networks file under social, whatever the provider tags them', () => {
  for (const slug of [
    'facebook',
    'instagram',
    'linkedin',
    'pinterest',
    'reddit',
    'snapchat',
    'threads',
    'tiktok',
    'twitter',
    'youtube',
  ]) {
    expect(catalogCategory(named('marketing-automation', 'video-&-audio'), slug)).toBe('social')
    expect(catalogCategory([], slug)).toBe('social')
  }
})

test('unknown, missing or unexpected categories leave the service without one', () => {
  for (const raw of [
    undefined,
    null,
    'crm',
    { id: 'crm' },
    42,
    [],
    ['Quantum Things'],
    [{ id: 7, name: null }],
    [null, 3, [], {}, '', '  '],
    [{ id: '__proto__' }, 'constructor', 'toString'],
    named('model-context-protocol', 'custom'),
  ]) {
    expect(catalogCategory(raw, 'quantum')).toBeNull()
  }
  expect(catalogCategory([], '__proto__')).toBeNull()
})

test('the provider slug, id and display name normalize to the same key', () => {
  expect(providerCategories([{ id: 'odd-one', name: 'CRM' }, 'Sales & Customer Support'])).toEqual([
    'crm',
    'sales-and-customer-support',
  ])
  expect(providerCategories([{ slug: 'video-&-audio', name: 'video & audio' }])).toEqual([
    'video-and-audio',
  ])
  expect(providerCategories([{ id: 'Quantum Things' }])).toEqual(['quantum-things'])
  expect(isMappedCategory('crm')).toBe(true)
  expect(isMappedCategory('quantum-things')).toBe(false)
})

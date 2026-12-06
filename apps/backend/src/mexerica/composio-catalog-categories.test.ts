import { expect, test } from 'bun:test'

import {
  catalogCategory,
  isMappedCategory,
  providerCategories,
} from './composio-catalog-categories'

import type { CatalogCategory } from './composio-catalog-categories'

test.each<[unknown, CatalogCategory]>([
  [[{ id: 'crm', name: 'CRM' }], 'sales'],
  [['Developer Tools & DevOps'], 'developer-tools'],
  [[{ name: 'Document & File Management' }], 'document'],
  [[{ id: 'collaboration-communication', name: 'Collaboration & Communication' }], 'messaging'],
  [['E-commerce'], 'ecommerce'],
  [['HR & Recruiting'], 'hr'],
])('a provider category %p maps to %p', (raw, expected) => {
  expect(catalogCategory(raw)).toBe(expected)
})

test('a service in several categories takes the narrowest one, whatever their order', () => {
  expect(catalogCategory(['AI & Machine Learning', 'Productivity & Project Management'])).toBe(
    'project-management',
  )
  expect(catalogCategory(['Productivity & Project Management', 'Scheduling & Booking'])).toBe(
    'meetings',
  )
  expect(catalogCategory(['Data & Analytics', 'Finance & Accounting'])).toBe('finance')
  expect(catalogCategory(['Quantum Things', 'Marketing & Social Media'])).toBe('marketing')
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
  ]) {
    expect(catalogCategory(raw)).toBeNull()
  }
})

test('the provider id and its display name normalize to the same key', () => {
  expect(providerCategories([{ id: 'odd-one', name: 'CRM' }, 'Sales & Customer Support'])).toEqual([
    'crm',
    'sales-and-customer-support',
  ])
  expect(providerCategories([{ id: 'Quantum Things' }])).toEqual(['quantum-things'])
  expect(isMappedCategory('crm')).toBe(true)
  expect(isMappedCategory('quantum-things')).toBe(false)
})

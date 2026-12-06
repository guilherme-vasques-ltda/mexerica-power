import { expect, test } from 'bun:test'

import { categoryReport, formatReport } from './catalog-category-report'

const toolkit = (slug: string, categories?: unknown, fields: Record<string, unknown> = {}) => ({
  slug,
  name: slug,
  type: 'native',
  auth_schemes: ['OAUTH2'],
  composio_managed_auth_schemes: ['OAUTH2'],
  meta: { description: 'Example', logo: 'https://example.com/logo.png', categories },
  ...fields,
})

test('the report pages the whole catalog with the server filters and category map', async () => {
  const pages: Record<string, { items: unknown[]; next_cursor: string | null }> = {
    first: {
      items: [
        toolkit('hubspot', [{ id: 'crm', name: 'CRM' }]),
        toolkit('zoom', ['Scheduling & Booking', 'Quantum Things']),
        toolkit('weird', ['Quantum Things', 'Space Ops']),
        toolkit('bare'),
        toolkit('gmail', ['Collaboration & Communication']),
        toolkit('keyless', ['CRM'], { no_auth: true }),
      ],
      next_cursor: 'c2',
    },
    c2: {
      items: [toolkit('salesforce', ['CRM']), { slug: 'Not A Slug' }, toolkit('odd', 'CRM')],
      next_cursor: null,
    },
  }
  const cursors: (string | null)[] = []
  const report = await categoryReport((cursor) => {
    cursors.push(cursor)

    return Promise.resolve(pages[cursor ?? 'first'])
  })

  expect(cursors).toEqual([null, 'c2'])
  expect(report).toEqual({
    listed: 6,
    withProviderCategory: 4,
    byCategory: { sales: 2, meetings: 1 },
    withoutCategory: 3,
    unmappedProviderCategories: [
      ['quantum-things', 2],
      ['space-ops', 1],
    ],
    skipped: 1,
  })
  expect(formatReport(report)).toContain('Without our category ("More services"): 3')
})

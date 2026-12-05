import { expect, test } from 'bun:test'

import {
  braveQueryAction,
  braveToolSlug,
  isMcpQueryRead,
  projectBraveWebResult,
} from './connector-query-tools'

test('Brave sends one pinned web query with bounded pagination and no extra effects', () => {
  expect(braveQueryAction(braveToolSlug, { query: 'fixture query' })).toEqual({
    slug: braveToolSlug,
    version: '00000000_00',
    arguments: { query: 'fixture query', count: 5, offset: 0 },
  })
  expect(() => braveQueryAction(braveToolSlug, { query: 'fixture', goggles: 'fixture' })).toThrow()
  expect(() => braveQueryAction(braveToolSlug, { query: 'fixture', count: 11 })).toThrow()
  expect(() => braveQueryAction('BRAVE_SEARCH_UNKNOWN', { query: 'fixture' })).toThrow()
})

test('Brave projects only bounded public web result fields from object or JSON data', () => {
  const item = { title: 'Fixture', url: 'https://example.org/docs' }
  const data = {
    web: {
      results: [
        { ...item, url: 'https://fixture@example.org/docs' },
        { ...item, description: { internal: 'fixture only' } },
        ...Array.from({ length: 10 }, () => ({ ...item, meta: 'fixture only' })),
      ],
    },
    unrelated: 'fixture only',
  }

  expect(projectBraveWebResult(data)).toEqual({ results: Array(8).fill(item) })
  expect(projectBraveWebResult(JSON.stringify(data))).toEqual({ results: Array(8).fill(item) })
  expect(projectBraveWebResult({ web: { results: [] } })).toEqual({ results: [] })
  expect(projectBraveWebResult({ data })).toBeNull()
  expect(projectBraveWebResult('invalid JSON')).toBeNull()
})

test('only documentation lookups are recognized as Context7 reads', () => {
  expect(
    isMcpQueryRead('context7', 'resolve-library-id', { libraryName: 'fixture', query: 'api' }),
  ).toBe(true)
  expect(
    isMcpQueryRead('context7', 'query-docs', { libraryId: '/fixture/example', query: 'api' }),
  ).toBe(true)
  expect(
    isMcpQueryRead('context7', 'query-docs', { libraryId: '/fixture/../example', query: 'api' }),
  ).toBe(false)
  expect(
    isMcpQueryRead('context7', 'query-docs', {
      libraryId: '/fixture/example',
      query: 'api',
      url: 'https://example.test',
    }),
  ).toBe(false)
  expect(isMcpQueryRead('context7', 'exec', { query: 'api' })).toBe(false)
})

test('Firecrawl search cannot opt into fetching result pages or data tools', () => {
  expect(
    isMcpQueryRead('firecrawl', 'firecrawl_search', { query: 'fixture query', limit: 3 }),
  ).toBe(true)
  expect(
    isMcpQueryRead('firecrawl', 'firecrawl_search', {
      query: 'fixture',
      limit: 3,
      scrapeOptions: {},
    }),
  ).toBe(false)
  expect(
    isMcpQueryRead('firecrawl', 'firecrawl_search', {
      query: 'fixture',
      limit: 3,
      source: 'alexandria',
    }),
  ).toBe(false)
  expect(isMcpQueryRead('firecrawl', 'firecrawl_crawl', { url: 'https://example.test' })).toBe(
    false,
  )
})

test('Firecrawl extraction only admits a public HTTPS page and the markdown format', () => {
  const parameters = { url: 'https://example.org/docs', formats: ['markdown'] }

  expect(isMcpQueryRead('firecrawl', 'firecrawl_scrape', parameters)).toBe(true)
  for (const url of [
    'https://localhost',
    'https://10.0.0.1',
    'http://169.254.169.254',
    'https://metadata.google.internal',
    'https://example.org:1234',
    'https://user@example.org/docs',
    'https://example.org./docs',
  ]) {
    expect(isMcpQueryRead('firecrawl', 'firecrawl_scrape', { ...parameters, url })).toBe(false)
  }
  expect(
    isMcpQueryRead('firecrawl', 'firecrawl_scrape', { ...parameters, formats: ['file'] }),
  ).toBe(false)
  expect(isMcpQueryRead('firecrawl', 'firecrawl_scrape', { ...parameters, headers: {} })).toBe(
    false,
  )
})

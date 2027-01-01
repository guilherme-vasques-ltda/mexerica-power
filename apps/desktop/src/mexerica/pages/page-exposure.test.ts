import assert from 'node:assert/strict'
import test from 'node:test'

import { pageExposure } from './page-exposure.ts'

import type { ListedPage } from '../../../shared/mexerica/pages'

const page: ListedPage = {
  id: 'summer',
  slug: 'summer',
  url: 'https://summer.mexerica.page/',
  title: 'Summer',
  version: 2,
  shows: 1,
  visibility: 'link',
  updatedAt: '2026-12-29T00:00:00Z',
  origin: null,
  expiresAt: 2000,
}

test('only pages with effective public access count as active', () => {
  const now = 1_000_000
  const pending = { ...page, review: { status: 'pending' as const } }

  assert.equal(pageExposure(page, now), 'public')
  assert.equal(pageExposure(pending, now), 'public')
  assert.equal(pageExposure({ ...pending, visibility: 'private' }, now), 'pending')
  assert.equal(pageExposure({ ...page, visibility: 'private' }, now), 'private')
  assert.equal(pageExposure(pending, 2_000_000), 'expired')
  assert.equal(pageExposure({ ...pending, deleting: true }, now), 'deleting')
})

test('a page whose deletion failed stays public while its address opens', () => {
  const now = 1_000_000
  const stuck = { ...page, deleting: true as const, stillOnline: true as const }

  assert.equal(pageExposure(stuck, now), 'public')
  assert.equal(pageExposure({ ...stuck, visibility: 'private' }, now), 'deleting')
  assert.equal(pageExposure(stuck, 2_000_000), 'deleting')
})

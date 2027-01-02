import assert from 'node:assert/strict'
import { test } from 'node:test'

import { pageFrames } from '../chrome-extension/mexerica/page-frames.ts'
import type { Frame } from '../chrome-extension/chrome-api.ts'

test('a different site is reported separately without sharing the frame URL', () => {
  const top: Frame = {
    frameId: 0,
    parentFrameId: -1,
    documentId: 'root',
    documentLifecycle: 'active',
    url: 'https://example.test/top',
  }
  const inside: Frame = {
    frameId: 1,
    parentFrameId: 0,
    parentDocumentId: top.documentId,
    documentId: 'inside',
    documentLifecycle: 'active',
    url: 'https://example.test/inside',
  }
  const other = {
    ...inside,
    documentId: 'other',
    frameId: 2,
    url: 'https://example.org/inside',
  }
  const hiddenBehindOtherSite = {
    ...inside,
    documentId: 'nested',
    frameId: 3,
    parentFrameId: 2,
    parentDocumentId: other.documentId,
  }

  assert.deepEqual(
    pageFrames([top, inside, other, hiddenBehindOtherSite], 'root', 'https://example.test'),
    {
      allowed: [top, inside],
      incomplete: true,
      otherSite: true,
    },
  )
  assert.deepEqual(pageFrames([top, inside], 'stale', 'https://example.test'), {
    allowed: [],
    incomplete: true,
    otherSite: false,
  })
})

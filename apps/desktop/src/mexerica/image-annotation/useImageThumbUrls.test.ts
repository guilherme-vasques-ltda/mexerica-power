// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { tokenVariables } from '../../../../../packages/design-tokens/src/tailwind.mjs'

import { createObjectUrlTracker } from './objectUrlTracker.ts'
import { ANNOTATION_PALETTE, DARK_OUTLINE_VAR, LIGHT_OUTLINE_VAR } from './palette.ts'
import { applyImageReplacement } from './useImageThumbUrls.ts'

test('every annotation palette and outline CSS var exists in design tokenVariables', () => {
  const vars = tokenVariables({ light: 'light', dark: 'dark' }) as {
    light: Record<string, string>
    dark: Record<string, string>
  }
  const allVars = [
    ...ANNOTATION_PALETTE.map((swatch) => swatch.cssVar),
    LIGHT_OUTLINE_VAR,
    DARK_OUTLINE_VAR,
  ]

  for (const name of allVars) {
    assert.ok(name in vars.light, `missing ${name} in light tokenVariables`)
    assert.ok(name in vars.dark, `missing ${name} in dark tokenVariables`)
  }
})

test('applyImageReplacement preserves order, revokes old blob, and handles missing oldPath', () => {
  const revoked: string[] = []
  const tracker = createObjectUrlTracker((url) => revoked.push(url))
  let paths = ['/img1.png', '/img2.png', '/img3.png']
  let thumbs: Record<string, string> = {
    '/img1.png': 'blob:old-1',
    '/img2.png': 'blob:old-2',
    '/img3.png': 'data:image/png;base64,3',
  }

  tracker.track('/img1.png', 'blob:old-1')
  tracker.track('/img2.png', 'blob:old-2')
  const setFilePaths = (updater: string[] | ((prev: string[]) => string[])) => {
    paths = typeof updater === 'function' ? updater(paths) : updater
  }
  const setImageThumbs = (
    updater: Record<string, string> | ((prev: Record<string, string>) => Record<string, string>),
  ) => {
    thumbs = typeof updater === 'function' ? updater(thumbs) : updater
  }

  assert.equal(
    applyImageReplacement({
      filePaths: paths,
      oldPath: '/img2.png',
      newPath: '/img2-annotated.png',
      previewUrl: 'blob:new-2',
      tracker,
      setFilePaths,
      setImageThumbs,
    }),
    true,
  )
  assert.deepEqual(paths, ['/img1.png', '/img2-annotated.png', '/img3.png'])
  assert.deepEqual(revoked, ['blob:old-2'])
  assert.equal(thumbs['/img2.png'], undefined)
  assert.equal(thumbs['/img2-annotated.png'], 'blob:new-2')

  assert.equal(
    applyImageReplacement({
      filePaths: paths,
      oldPath: '/deleted.png',
      newPath: '/deleted-annotated.png',
      previewUrl: 'blob:orphan',
      tracker,
      setFilePaths,
      setImageThumbs,
    }),
    false,
  )
  assert.deepEqual(paths, ['/img1.png', '/img2-annotated.png', '/img3.png'])
  assert.deepEqual(revoked, ['blob:old-2', 'blob:orphan'])
})

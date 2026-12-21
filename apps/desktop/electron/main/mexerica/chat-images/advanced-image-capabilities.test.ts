import { strict as assert } from 'node:assert'
import { test } from 'node:test'

import {
  matchChatImageOptions,
  openAiAdvancedImageCapabilities,
} from './advanced-image-capabilities.ts'

test('only the two supported models advertise advanced OpenAI options', () => {
  assert.equal(openAiAdvancedImageCapabilities('other', 'create'), undefined)
  for (const model of ['gpt-image-2.6-flare', 'gpt-image-2.6-sunburst']) {
    assert.equal(openAiAdvancedImageCapabilities(model, 'create')?.maxReferences, 0)
    assert.equal(openAiAdvancedImageCapabilities(model, 'edit')?.maxReferences, 16)
    assert.equal(openAiAdvancedImageCapabilities(model, 'edit')?.supportsPartialStream, true)
    for (const operation of ['create', 'edit'] as const) {
      const caps = openAiAdvancedImageCapabilities(model, operation)

      assert.deepEqual(caps?.qualityByResolution?.['4K'], [
        'low',
        'medium',
        'high',
        'xhigh',
        'max',
        'auto',
      ])
      assert.equal(caps?.contentFilter, 'less-restrictive')
    }
  }
})

test('checks requested pairs, reference counts and preview capability together', () => {
  const create = openAiAdvancedImageCapabilities('gpt-image-2.6-flare', 'create')
  const edit = openAiAdvancedImageCapabilities('gpt-image-2.6-flare', 'edit')
  const result = { aspectRatio: '9:16', resolution: '4K', preview: true }

  assert.ok(create)
  assert.ok(edit)
  assert.deepEqual(matchChatImageOptions(edit, result, 16), {
    aspectRatio: '9:16',
    resolution: '4K',
    width: 2160,
    height: 3840,
    preview: true,
    quality: 'low',
    contentFilter: 'less-restrictive',
  })
  assert.equal(matchChatImageOptions(edit, result, 17), undefined)
  assert.equal(matchChatImageOptions(edit, result, 0), undefined)
  assert.equal(matchChatImageOptions(create, result, 1), undefined)
  assert.equal(matchChatImageOptions(create, { ...result, aspectRatio: '1:1' }, 0), undefined)
  assert.equal(
    matchChatImageOptions({ ...edit, supportsPartialStream: false }, result, 1),
    undefined,
  )
  assert.equal(matchChatImageOptions(create, { ...result, preview: 'true' }, 0), undefined)
  assert.deepEqual(matchChatImageOptions(create, { aspectRatio: '1:1', resolution: '1K' }, 0), {
    aspectRatio: '1:1',
    resolution: '1K',
    width: 1024,
    height: 1024,
    preview: false,
    quality: 'low',
    contentFilter: 'less-restrictive',
  })
  assert.equal(matchChatImageOptions(create, null, 0), undefined)
  assert.equal(matchChatImageOptions(edit, result, 1.5), undefined)
  assert.equal(matchChatImageOptions(edit, { ...result, quality: 'xhigh' }, 1)?.quality, 'xhigh')
  assert.equal(matchChatImageOptions(edit, { ...result, quality: 'unknown' }, 1), undefined)
  assert.equal(
    matchChatImageOptions(
      { ...edit, qualityByResolution: { '4K': ['low'] } },
      { ...result, quality: 'high' },
      1,
    ),
    undefined,
  )
})

test('every OpenAI size follows the declared ratio and all documented size limits', () => {
  const caps = openAiAdvancedImageCapabilities('gpt-image-2.6-sunburst', 'create')

  assert.ok(caps)
  for (const { aspectRatio, width, height } of caps.sizes) {
    const [w, h] = aspectRatio.split(':').map(Number)

    assert.equal(width * h, height * w)
    assert.equal(width % 16, 0)
    assert.equal(height % 16, 0)
    assert.ok(Math.max(width, height) <= 3840)
    assert.ok(width * height >= 655_360 && width * height <= 8_294_400)
  }
})

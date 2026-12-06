import { expect, test } from 'bun:test'

import { previewSentence } from './preview-sentence'

test('the preview speaks every language of the app', () => {
  const english = previewSentence('en')

  for (const tag of ['pt-BR', 'es', 'fr', 'ja', 'ko', 'id', 'th', 'zh-CN', 'zh-TW']) {
    expect(previewSentence(tag)).not.toBe(english)
  }
  expect(previewSentence('zh-TW')).not.toBe(previewSentence('zh-CN'))
  expect(previewSentence('zh-Hant')).toBe(previewSentence('zh-TW'))
})

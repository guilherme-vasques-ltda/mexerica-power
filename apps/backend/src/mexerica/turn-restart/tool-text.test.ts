import { expect, test } from 'bun:test'

import { handedOver } from '@/mexerica/empty-reply/reply'
import { SUPPORTED_LANGUAGES } from '@/mexerica/error-copy'

import { restartedToolText } from './tool-text'

test('every language has its own text, without the origin’s name', () => {
  const texts = SUPPORTED_LANGUAGES.map(restartedToolText)

  expect(new Set(texts).size).toBe(SUPPORTED_LANGUAGES.length)
  expect(texts.join(' ')).not.toMatch(/nuphos/i)
  expect(restartedToolText('en-US')).toBe(restartedToolText('en'))
})

test('a delivery a restart cut may have gone through, whatever the language', () => {
  for (const language of SUPPORTED_LANGUAGES)
    expect(
      handedOver([
        {
          type: 'tool-channel_post',
          toolCallId: 'c',
          state: 'output-error',
          input: {},
          errorText: restartedToolText(language),
        },
      ]),
    ).toBe(true)
})

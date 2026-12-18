// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'
import { liveProvidersOf } from './mexerica-skyberga'

test('an empty Live provider list offers all of them, and a list turns off the ones it leaves out', () => {
  expect(liveProvidersOf([])).toEqual([
    'gemini_live',
    'openai_realtime',
    'gemini_duplex',
    'openai_live',
  ])
  expect(liveProvidersOf(['openai_live', 'gemini_live'])).toEqual(['gemini_live', 'openai_live'])
  expect(liveProvidersOf(['gemini', 'openai'])).toEqual([])
})

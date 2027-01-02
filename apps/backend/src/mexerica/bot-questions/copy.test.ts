import { expect, test } from 'bun:test'

import { SUPPORTED_LANGUAGES } from '@/mexerica/error-copy'

import copy from './copy.json'

test('all refusal copy ships in the 21 account languages with matching variables', () => {
  expect(new Set(Object.keys(copy))).toEqual(new Set(SUPPORTED_LANGUAGES))
  const variables = (text: string) =>
    (text.match(/\{[^{}]+\}/g) ?? []).toSorted((a, b) => a.localeCompare(b))
  const reasons = Object.keys(copy.en) as (keyof typeof copy.en)[]

  expect(new Set(reasons)).toEqual(
    new Set(['daily', 'deleted', 'passes', 'self', 'unavailable', 'unknown']),
  )
  for (const language of SUPPORTED_LANGUAGES) {
    expect(new Set(Object.keys(copy[language]))).toEqual(new Set(reasons))
    for (const reason of reasons) {
      expect(copy[language][reason].trim()).not.toBe('')
      expect(variables(copy[language][reason])).toEqual(variables(copy.en[reason]))
      if (language !== 'en') expect(copy[language][reason]).not.toBe(copy.en[reason])
    }
  }
})

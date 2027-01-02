import { expect, test } from 'bun:test'

import { SUPPORTED_LANGUAGES } from '@/mexerica/error-copy'

import copy from './copy.json'
import withoutTarget from './copy-without-target.json'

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

test('refusals without a destination name are localized in every account language', () => {
  expect(new Set(Object.keys(withoutTarget))).toEqual(new Set(SUPPORTED_LANGUAGES))
  for (const language of SUPPORTED_LANGUAGES) {
    const generic = withoutTarget[language]

    expect(new Set(Object.keys(generic))).toEqual(new Set(['daily', 'passes', 'unavailable']))
    for (const reason of ['daily', 'passes', 'unavailable'] as const) {
      expect(generic[reason]).not.toContain('{name}')
      expect(generic[reason].includes('{limit}')).toBe(reason !== 'unavailable')
      if (language !== 'en') expect(generic[reason]).not.toBe(withoutTarget.en[reason])
    }
  }
})

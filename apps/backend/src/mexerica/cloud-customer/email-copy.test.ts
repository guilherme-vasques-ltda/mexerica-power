import { expect, test } from 'bun:test'

import { SUPPORTED_LANGUAGES } from '@/mexerica/error-copy'

import emailCopy from './email-copy.json'

const slots = (value: string) => value.match(/\{\w+\}/gu)?.sort() ?? []

test('cloud sale email copy covers every supported language and keeps date placeholders', () => {
  expect(Object.keys(emailCopy).sort((a, b) => a.localeCompare(b))).toEqual(
    [...SUPPORTED_LANGUAGES].sort((a, b) => a.localeCompare(b)),
  )

  const source = emailCopy.en

  for (const language of SUPPORTED_LANGUAGES) {
    const translated = emailCopy[language]

    for (const key of Object.keys(source) as (keyof typeof source)[]) {
      expect(translated[key].trim()).not.toBe('')
    }
    expect(slots(translated.retentionBody)).toEqual(slots(source.retentionBody))
  }
})

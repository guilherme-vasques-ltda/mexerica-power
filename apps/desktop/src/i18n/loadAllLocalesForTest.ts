// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { LOCALES } from './languages.ts'

import type { Messages } from './index.ts'
import type { Locale } from './languages.ts'

const NON_ENGLISH_LOCALES = LOCALES.map((entry) => entry.code).filter(
  (code): code is Exclude<Locale, 'en'> => code !== 'en',
)

/** Reads all non-English locale JSON catalogs from disk for test suites only. */
export function loadAllLocalesForTest(): Record<Exclude<Locale, 'en'>, Messages> {
  const result = {} as Record<Exclude<Locale, 'en'>, Messages>

  for (const code of NON_ENGLISH_LOCALES) {
    const filePath = fileURLToPath(new URL(`./locales/${code}.json`, import.meta.url))

    result[code] = JSON.parse(readFileSync(filePath, 'utf8')) as Messages
  }

  return result
}

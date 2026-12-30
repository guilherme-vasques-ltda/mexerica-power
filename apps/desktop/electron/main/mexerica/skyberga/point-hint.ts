// The words beside the pointer while the person points: what to do and how to leave. They stop
// coming once the gesture worked a few times.
import { readFileSync, writeFileSync } from 'node:fs'

import { POINT_HELP_LOCALES } from '../../../../src/mexerica/skyberga/copy.point-help.ts'

import type { Locale } from '../../../../src/i18n/languages.ts'

const HINT = 'Click or drag · Esc leaves'

/** After this many times that worked, the person knows it. */
export const HINT_TIMES = 3

export function createPointHint(file: string, locale: () => Locale) {
  function worked(): number {
    try {
      return Number(readFileSync(file, 'utf8')) || 0
    } catch {
      return 0
    }
  }

  return {
    text: (): string | null => {
      const language = locale()

      if (worked() >= HINT_TIMES) return null

      return language === 'en' ? HINT : POINT_HELP_LOCALES[language][HINT]
    },
    learned: () => {
      const times = worked()

      if (times < HINT_TIMES) writeFileSync(file, String(times + 1), { mode: 0o600 })
    },
  }
}

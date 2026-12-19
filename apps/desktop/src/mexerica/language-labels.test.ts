import assert from 'node:assert/strict'
import { test } from 'node:test'

import { LOCALES } from '../i18n/languages.ts'

const REGION: Record<string, string> = {
  en: 'English (United States)',
  'zh-TW': '繁體中文 (Taiwan)',
  'zh-CN': '简体中文 (China)',
  ja: '日本語 (Japan)',
  ko: '한국어 (South Korea)',
  th: 'ไทย (Thailand)',
  id: 'Bahasa Indonesia (Indonesia)',
  es: 'Español (Spain)',
  'es-AR': 'Español (Argentina)',
  'pt-BR': 'Português (Brazil)',
  'pt-PT': 'Português (Portugal)',
  fr: 'Français (France)',
  hi: 'हिन्दी (India)',
  it: 'Italiano (Italy)',
  bn: 'বাংলা (Bangladesh)',
  ru: 'Русский (Russia)',
  ur: 'اردو (Pakistan)',
  gn: "Avañe'ẽ (Paraguay)",
  de: 'Deutsch (Germany)',
  pl: 'Polski (Poland)',
  uk: 'Українська (Ukraine)',
}

test('each language shows its native name with the country in English', () => {
  assert.deepEqual(Object.fromEntries(LOCALES.map((l) => [l.code, l.name])), REGION)
})

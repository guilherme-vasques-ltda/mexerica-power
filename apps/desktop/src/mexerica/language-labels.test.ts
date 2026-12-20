import assert from 'node:assert/strict'
import { test } from 'node:test'

import { LOCALES } from '../i18n/languages.ts'

const NATIVE: Record<string, string> = {
  en: 'English (United States)',
  'zh-TW': '繁體中文 (台灣)',
  'zh-CN': '简体中文 (中国)',
  ja: '日本語 (日本)',
  ko: '한국어 (대한민국)',
  th: 'ไทย (ประเทศไทย)',
  id: 'Bahasa Indonesia (Indonesia)',
  es: 'Español (España)',
  'es-AR': 'Español (Argentina)',
  'pt-BR': 'Português (Brasil)',
  'pt-PT': 'Português (Portugal)',
  fr: 'Français (France)',
  hi: 'हिन्दी (भारत)',
  it: 'Italiano (Italia)',
  bn: 'বাংলা (বাংলাদেশ)',
  ru: 'Русский (Россия)',
  ur: 'اردو (پاکستان)',
  gn: "Avañe'ẽ (Paraguái)",
  de: 'Deutsch (Deutschland)',
  pl: 'Polski (Polska)',
  uk: 'Українська (Україна)',
}

test('each language shows its name and its country in its own language', () => {
  assert.deepEqual(Object.fromEntries(LOCALES.map((l) => [l.code, l.name])), NATIVE)
})

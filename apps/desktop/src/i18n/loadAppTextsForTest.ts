// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export const APPS = join(import.meta.dirname, '../../..')
const json = (path: string) => JSON.parse(readFileSync(join(APPS, path), 'utf8'))

export type AppText = { id: string; english: string; translations: Record<string, string[]> }

const LOCALES = [
  'pt-BR',
  'pt-PT',
  'es',
  'es-AR',
  'fr',
  'it',
  'de',
  'pl',
  'ru',
  'uk',
  'id',
  'ja',
  'ko',
  'th',
  'zh-CN',
  'zh-TW',
  'hi',
  'bn',
  'ur',
  'gn',
]

export function desktop(): AppText[] {
  const plain = json('desktop/src/mexerica/plain-text/en.json') as Record<string, string>
  const messages = Object.fromEntries(
    LOCALES.map((locale) => [locale, json(`desktop/src/i18n/locales/${locale}.json`)]),
  ) as Record<string, Record<string, string>>

  return Object.keys(messages['pt-BR']!).map((key) => ({
    id: key,
    english: plain[key] ?? key.replace(/\|[^|]*$/u, ''),
    translations: Object.fromEntries(LOCALES.map((locale) => [locale, [messages[locale]![key]!]])),
  }))
}

type Unit = { stringUnit?: { value: string } } & Record<string, unknown>
const IOS: Record<string, string> = { 'zh-CN': 'zh-Hans', 'zh-TW': 'zh-Hant' }

function values(node: unknown): string[] {
  if (!node || typeof node !== 'object') return []
  const unit = (node as Unit).stringUnit

  return unit ? [unit.value] : Object.values(node).flatMap(values)
}

export function ios(): AppText[] {
  const { strings } = json('ios/Shared/Localizable.xcstrings') as {
    strings: Record<string, { localizations?: Record<string, unknown> }>
  }

  return Object.entries(strings).map(([key, { localizations = {} }]) => ({
    id: key,
    english: localizations.en ? values(localizations.en).join('\n') : key,
    translations: Object.fromEntries(
      LOCALES.map((locale) => [locale, values(localizations[IOS[locale] ?? locale])]),
    ),
  }))
}

const ANDROID: Record<string, string> = {
  'pt-BR': 'pt-rBR',
  'pt-PT': 'pt-rPT',
  'es-AR': 'es-rAR',
  id: 'in',
  gn: 'b+gn',
  'zh-CN': 'zh-rCN',
  'zh-TW': 'zh-rTW',
}

export const ENTRY = /<(string|plurals|string-array) name="(\w+)"[^>]*>([\s\S]*?)<\/\1>/gu

export function android(): AppText[] {
  return ['android/app/src/main/res', 'android/mexerica/res'].flatMap((root) => {
    const read = (qualifier: string) => {
      const dir = join(APPS, root, `values${qualifier}`)

      return new Map(
        readdirSync(dir)
          .filter((name) => name.endsWith('.xml'))
          .flatMap((name) => [...readFileSync(join(dir, name), 'utf8').matchAll(ENTRY)])
          .map((match) => [match[2]!, match[3]!]),
      )
    }
    const translated = LOCALES.map(
      (locale) => [locale, read(`-${ANDROID[locale] ?? locale}`)] as const,
    )

    return [...read('')].map(([name, english]) => ({
      id: name,
      english,
      translations: Object.fromEntries(
        translated.map(([locale, texts]) => [locale, texts.has(name) ? [texts.get(name)!] : []]),
      ),
    }))
  })
}

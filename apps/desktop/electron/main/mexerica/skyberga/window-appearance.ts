import { createRequire } from 'node:module'
import { activeLocaleCode } from '../../i18n.ts'

export function appearanceArgs() {
  const { nativeTheme } = createRequire(import.meta.url)('electron') as typeof import('electron')
  const args = [`--mexerica-locale=${activeLocaleCode()}`]

  if (nativeTheme) args.push(`--mexerica-dark=${nativeTheme.shouldUseDarkColors ? 1 : 0}`)

  return args
}

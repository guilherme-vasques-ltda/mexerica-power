// Skyberga's own text catalog. The app's translate function requires every key in all locale
// files, which live outside this folder, so these components use `sky` until the keys are
// merged there. It follows the same rules: the English text is the key, `{name}` marks a
// placeholder, and a `|context` suffix only tells keys apart.
import { locale } from '../../i18n/index.ts'
import { launchText } from '../../../../../packages/skyberga/src/launch-copy.ts'
import { englishText, fillText } from '../../i18n/languages.ts'

import { HUD_PT_BR } from './copy.hud.ts'
import { LIVE_PT_BR } from './copy.live.ts'
import { POINT_PT_BR } from './copy.point.ts'
import { SETTINGS_PT_BR } from './copy.settings.ts'
import { V12_PT_BR } from './copy.v12.ts'
import { V13_PT_BR } from './copy.v13.ts'

export const SKY_PT_BR = {
  ...HUD_PT_BR,
  ...POINT_PT_BR,
  ...SETTINGS_PT_BR,
  ...V12_PT_BR,
  ...V13_PT_BR,
  ...LIVE_PT_BR,
}

export type SkyKey = keyof typeof SKY_PT_BR
export type SkyLanguage = 'en' | 'pt-BR'
export type SkyVars = Record<string, string | number>

/** Portuguese for the Brazilian locale, English for every other one. */
export const skyLanguage = (): SkyLanguage => (locale === 'pt-BR' ? 'pt-BR' : 'en')

export function sky(key: SkyKey, vars?: SkyVars, language?: SkyLanguage): string {
  if (
    key === 'Open Skyberga' ||
    key === 'Ready' ||
    key === 'Thinking' ||
    key === 'Change or remove key' ||
    key === 'Only filtered screen labels go to TypeSafe. Never what you typed.'
  )
    return launchText(language ?? locale, key)

  return fillText((language ?? skyLanguage()) === 'pt-BR' ? SKY_PT_BR[key] : englishText(key), vars)
}

/** Picks the singular or the plural key and fills `{n}`. */
export function skyCount(n: number, one: SkyKey, many: SkyKey, language?: SkyLanguage): string {
  return sky(n === 1 ? one : many, { n }, language)
}

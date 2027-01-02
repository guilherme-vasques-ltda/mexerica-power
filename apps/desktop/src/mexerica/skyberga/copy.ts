// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Skyberga's own text catalog. The app's translate function requires every key in all locale
// files, which live outside this folder, so these components use `sky` until the keys are
// merged there. It follows the same rules: the English text is the key, `{name}` marks a
// placeholder, and a `|context` suffix only tells keys apart.
import { launchText } from '../../../../../packages/skyberga/src/launch-copy.ts'
import { locale } from '../../i18n/index.ts'
import { englishText, fillText } from '../../i18n/languages.ts'

import { ANSWER_LOCALES, ANSWER_PT_BR } from './copy.answer.ts'
import { BAR_LOCALES, BAR_PT_BR } from './copy.bar.ts'
import { CARD_LOCALES } from './copy.card.ts'
import { CONTROL_LOCALES, CONTROL_PT_BR } from './copy.control.ts'
import { CROP_LOCALES } from './copy.crop.ts'
import { DECISION_PROVIDERS_LOCALES, DECISION_PROVIDERS_PT_BR } from './copy.decision-providers.ts'
import { ENGINE_LOCALES, ENGINE_PT_BR } from './copy.engine.ts'
import { HUD_PT_BR } from './copy.hud.ts'
import { LIVE_ACT_LOCALES, LIVE_ACT_PT_BR } from './copy.live-act.ts'
import { LIVE_AUDIO_LOCALES, LIVE_AUDIO_PT_BR } from './copy.live-audio.ts'
import { LIVE_CAPTION_LOCALES, LIVE_CAPTION_PT_BR } from './copy.live-caption.ts'
import { LIVE_COST_LOCALES, LIVE_COST_PT_BR } from './copy.live-cost.ts'
import { LIVE_FREE_KEY_LOCALES, LIVE_FREE_KEY_PT_BR } from './copy.live-free-key.ts'
import { LIVE_MODE_LOCALES } from './copy.live-mode-locales.ts'
import { LIVE_PAUSE_LOCALES, LIVE_PAUSE_PT_BR } from './copy.live-pause.ts'
import { LIVE_PROVIDERS_LOCALES, LIVE_PROVIDERS_PT_BR } from './copy.live-providers.ts'
import { LIVE_SCREEN_LOCALES, LIVE_SCREEN_PT_BR } from './copy.live-screen.ts'
import {
  LIVE_VOICE_CONNECTION_ACTION_EN,
  LIVE_VOICE_CONNECTION_EN,
  LIVE_VOICE_CONNECTION_STATE_EN,
  liveVoiceConnectionText,
} from './copy.live-voice-connection.ts'
import { LIVE_PT_BR } from './copy.live.ts'
import { LOCK_LOCALES, LOCK_PT_BR } from './copy.lock.ts'
import { MODE_LOCALES } from './copy.modes.ts'
import { NOTES_LOCALES, NOTES_PT_BR } from './copy.notes.ts'
import { NUMBERS_LOCALES, NUMBERS_PT_BR } from './copy.numbers.ts'
import { OPEN_LOCALES, OPEN_PT_BR } from './copy.open.ts'
import { PANEL_LOCALES } from './copy.panel-locales.ts'
import { POINT_HELP_LOCALES, POINT_HELP_PT_BR } from './copy.point-help.ts'
import { POINT_PT_BR } from './copy.point.ts'
import { QUICK_LOCALES, QUICK_PT_BR } from './copy.quick.ts'
import { REPLY_LOCALES, REPLY_PT_BR } from './copy.reply.ts'
import { RESULT_ACTION_LOCALES, RESULT_ACTION_PT_BR } from './copy.result-action.ts'
import { RESULT_LOCALES, RESULT_PT_BR } from './copy.result.ts'
import { SAVED_LOCALES, SAVED_PT_BR } from './copy.saved.ts'
import { SECTIONS_LOCALES, SECTIONS_PT_BR } from './copy.sections.ts'
import { SEEN_LOCALES, SEEN_PT_BR } from './copy.seen.ts'
import { SETTINGS_LOCALES } from './copy.settings-locales.ts'
import { SETTINGS_PT_BR } from './copy.settings.ts'
import { V12_PT_BR } from './copy.v12.ts'
import { V13_PT_BR } from './copy.v13.ts'
import { pcPanel } from './pc.ts'

import type { Locale } from '../../i18n/languages.ts'
import type { QuickKey } from './copy.quick.ts'

export const SKY_PT_BR = {
  ...HUD_PT_BR,
  ...POINT_PT_BR,
  ...POINT_HELP_PT_BR,
  ...SETTINGS_PT_BR,
  ...V12_PT_BR,
  ...V13_PT_BR,
  ...LIVE_PT_BR,
  ...LIVE_ACT_PT_BR,
  ...LIVE_AUDIO_PT_BR,
  ...LOCK_PT_BR,
  ...OPEN_PT_BR,
  ...ANSWER_PT_BR,
  ...REPLY_PT_BR,
  ...SAVED_PT_BR,
  ...SECTIONS_PT_BR,
  ...NOTES_PT_BR,
  ...LIVE_COST_PT_BR,
  ...LIVE_PAUSE_PT_BR,
  ...LIVE_PROVIDERS_PT_BR,
  ...LIVE_FREE_KEY_PT_BR,
  ...LIVE_CAPTION_PT_BR,
  ...LIVE_SCREEN_PT_BR,
  ...LIVE_VOICE_CONNECTION_EN,
  ...LIVE_VOICE_CONNECTION_STATE_EN,
  ...LIVE_VOICE_CONNECTION_ACTION_EN,
  ...QUICK_PT_BR,
  ...ENGINE_PT_BR,
  ...DECISION_PROVIDERS_PT_BR,
  ...BAR_PT_BR,
  ...NUMBERS_PT_BR,
  ...SEEN_PT_BR,
  ...CONTROL_PT_BR,
  ...RESULT_ACTION_PT_BR,
  ...RESULT_PT_BR,
}

export type SkyKey = keyof typeof SKY_PT_BR
export type SkyLanguage = Locale
export type SkyVars = Record<string, string | number>

/** Active app locale. Every text here is in all 21. */
export const skyLanguage = (): SkyLanguage => locale

/** The forms of the word "Mac" that would not read well with "PC" in their place. */
const PC_FORMS: Record<string, string> = {
  Macs: 'PCs',
  Mac이: 'PC가',
  Mac을: 'PC를',
  Mac은: 'PC는',
  Mac과: 'PC와',
}

export function sky(key: SkyKey, vars?: SkyVars, language: SkyLanguage = skyLanguage()): string {
  const text = translation(key, language)

  if (!pcPanel || !key.includes('Mac') || key.includes('Windows')) return fillText(text, vars)
  const local = text.replace(/\bMac(?:owi|[sua이을은과])?(?![a-zA-Z])/g, (word) =>
    language === 'ru' || language === 'uk' ? 'ПК' : (PC_FORMS[word] ?? 'PC'),
  )

  return fillText(local, vars)
}

function translation(key: SkyKey, language: SkyLanguage): string {
  if (
    key === 'Thinking' ||
    key === 'Change or remove key' ||
    key === 'Only filtered screen labels go to TypeSafe. Never what you typed.'
  )
    return launchText(language, key)
  if (language === 'en') return englishText(key)
  const voiceConnectionText = liveVoiceConnectionText(key, language)

  if (voiceConnectionText !== undefined) return voiceConnectionText
  const quickTable = QUICK_LOCALES[language]

  if (Object.hasOwn(quickTable, key)) return quickTable[key as QuickKey]
  for (const table of [
    LIVE_ACT_LOCALES[language],
    LIVE_AUDIO_LOCALES[language],
    LOCK_LOCALES[language],
    OPEN_LOCALES[language],
    ANSWER_LOCALES[language],
    REPLY_LOCALES[language],
    SAVED_LOCALES[language],
    SECTIONS_LOCALES[language],
    NOTES_LOCALES[language],
    LIVE_COST_LOCALES[language],
    LIVE_PAUSE_LOCALES[language],
    LIVE_PROVIDERS_LOCALES[language],
    LIVE_FREE_KEY_LOCALES[language],
    LIVE_CAPTION_LOCALES[language],
    LIVE_SCREEN_LOCALES[language],
    ENGINE_LOCALES[language],
    DECISION_PROVIDERS_LOCALES[language],
    language === 'pt-BR' ? {} : SETTINGS_LOCALES[language],
    BAR_LOCALES[language],
    NUMBERS_LOCALES[language],
    SEEN_LOCALES[language],
    POINT_HELP_LOCALES[language],
    CONTROL_LOCALES[language],
    RESULT_ACTION_LOCALES[language],
    RESULT_LOCALES[language],
    language === 'pt-BR' ? {} : CARD_LOCALES[language],
    language === 'pt-BR' ? {} : MODE_LOCALES[language],
    language === 'pt-BR' ? {} : CROP_LOCALES[language],
    language === 'pt-BR' ? {} : PANEL_LOCALES[language],
    language === 'pt-BR' ? {} : LIVE_MODE_LOCALES[language],
  ] as Record<string, string>[])
    if (Object.hasOwn(table, key)) return table[key]

  return language === 'pt-BR' ? SKY_PT_BR[key] : englishText(key)
}

/** Picks the singular or the plural key and fills `{n}`. */
export function skyCount(n: number, one: SkyKey, many: SkyKey, language?: SkyLanguage): string {
  return sky(n === 1 ? one : many, { n }, language)
}

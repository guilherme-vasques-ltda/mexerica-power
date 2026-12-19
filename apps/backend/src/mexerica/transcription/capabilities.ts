// What the transcription routes announce, each key present only when on: an old app reads none.
import { TRANSCRIPTION_SOURCES } from './preferences'
import {
  DEFAULT_TRANSCRIPTION_SETTINGS,
  TRANSCRIPTION_CONTACTS,
  TRANSCRIPTION_MEDIA,
} from './settings'

import type { TranscriptionProvider } from './preferences'
import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'

/**
 * The providers a person may pick: Deepgram only with their own key, Mamute with theirs or the
 * operator's. Absent where nothing is left to pick from.
 */
function choiceOf(
  offered: readonly TranscriptionProvider[],
  personalKey: boolean,
  managed: boolean,
) {
  const providers = offered.filter((provider) =>
    provider === 'deepgram' ? personalKey : personalKey || managed,
  )

  return providers.length > 0
    ? { choice: { version: 1 as const, providers, sources: TRANSCRIPTION_SOURCES } }
    : {}
}

export type TranscriptionCapabilities = {
  transcription?: {
    version: 1
    media: typeof TRANSCRIPTION_MEDIA
    contacts: typeof TRANSCRIPTION_CONTACTS
    defaults: typeof DEFAULT_TRANSCRIPTION_SETTINGS
    /** Present when this server can keep a person's own provider key. */
    personalKey?: true
    /** Present only where the operator set their own key: a self-hosted server never shows it. */
    managed?: true
    /** Present only where the operator also offers buying more than the free minutes. */
    overage?: true
    /** The owner turns the bot's transcription and translation tools on at `bots/:botId/tools`. */
    botTools: 1
    /**
     * Present where a person may pick the provider and the sources at `preferences`: the providers
     * this server lets them pick, Mamute first, and the sources each switch covers.
     */
    choice?: {
      version: 1
      providers: TranscriptionProvider[]
      sources: typeof TRANSCRIPTION_SOURCES
    }
  }
  /** Beside `transcription` only, where the operator turned translation on too. */
  translation?: {
    version: 1
    personalKey?: true
    managed?: true
    /** Present only where the operator also offers buying more than the free characters. */
    overage?: true
    /** The longest text or WebVTT one request may send. */
    maxChars: number
  }
}

/**
 * What this server supports, each key present only when on: an old app reads none of them. The
 * offer exists only when something can pay for a transcription: a person's own key this server
 * can keep, or the operator's.
 */
export function transcriptionCapabilities(
  settings: Pick<
    MexericaTranscriptionSettings,
    'enabled' | 'managedKey' | 'overageUsdPerHour' | 'translation'
  >,
  personalKey = false,
  offered?: readonly TranscriptionProvider[],
): TranscriptionCapabilities {
  const managed = Boolean(settings.managedKey)

  if (!settings.enabled || (!managed && !personalKey)) return {}
  const { translation } = settings
  const payers = {
    ...(personalKey ? { personalKey: true as const } : {}),
    ...(managed ? { managed: true as const } : {}),
  }

  return {
    transcription: {
      version: 1,
      media: TRANSCRIPTION_MEDIA,
      contacts: TRANSCRIPTION_CONTACTS,
      defaults: DEFAULT_TRANSCRIPTION_SETTINGS,
      ...(personalKey ? { personalKey: true as const } : {}),
      ...(managed ? { managed: true as const } : {}),
      ...(managed && settings.overageUsdPerHour !== null ? { overage: true as const } : {}),
      botTools: 1,
      ...(offered && choiceOf(offered, personalKey, managed)),
    },
    ...(translation && {
      translation: {
        version: 1,
        ...payers,
        ...(managed && translation.overageUsdPerMChars !== null ? { overage: true as const } : {}),
        maxChars: translation.maxChars,
      },
    }),
  }
}

// Transcription of received media (MEP-191), announced on /agent/mexerica-transcription/capabilities.
// An app asks before showing anything; a server without it answers {} and the app shows nothing new.
import { Hono } from 'hono'

import { config } from '@/config'

import {
  DEFAULT_TRANSCRIPTION_SETTINGS,
  TRANSCRIPTION_CONTACTS,
  TRANSCRIPTION_MEDIA,
} from './settings'

import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'
import type { AuthVariables } from '@/middleware/auth'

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
  }
}

/**
 * What this server supports, each key present only when on: an old app reads none of them. The
 * offer exists only when something can pay for a transcription: a person's own key this server
 * can keep, or the operator's.
 */
export function transcriptionCapabilities(
  settings: Pick<MexericaTranscriptionSettings, 'enabled' | 'managedKey' | 'overageUsdPerHour'>,
  personalKey = false,
): TranscriptionCapabilities {
  const managed = Boolean(settings.managedKey)

  if (!settings.enabled || (!managed && !personalKey)) return {}

  return {
    transcription: {
      version: 1,
      media: TRANSCRIPTION_MEDIA,
      contacts: TRANSCRIPTION_CONTACTS,
      defaults: DEFAULT_TRANSCRIPTION_SETTINGS,
      ...(personalKey ? { personalKey: true as const } : {}),
      ...(managed ? { managed: true as const } : {}),
      ...(managed && settings.overageUsdPerHour !== null ? { overage: true as const } : {}),
    },
  }
}

export function createTranscriptionRoutes(
  settings: () => MexericaTranscriptionSettings = () => config.mexericaTranscription,
) {
  const app = new Hono<{ Variables: AuthVariables }>()

  app.get('/mexerica-transcription/capabilities', (c) => {
    c.header('Cache-Control', 'no-store')

    return c.json(transcriptionCapabilities(settings()))
  })

  return app
}

// Each person's transcription choice (MEP-944): which provider their audio and video go to, and
// which sources may send any at all. Nothing saved reads as today's behaviour: Mamute, with every
// source on. A choice is never swapped for another provider: one outside the operator's list, or
// one without its key, is refused with its own error.
import { z } from 'zod'

import { config } from '@/config'
import { DEFAULT_TRANSCRIPTION_PROVIDERS } from '@/config/mexerica-voice'
import { db } from '@/lib/db'

export const TRANSCRIPTION_PROVIDERS = ['mamute', 'deepgram'] as const
export type TranscriptionProvider = (typeof TRANSCRIPTION_PROVIDERS)[number]

/** Where media comes from: WhatsApp messages, files in a chat, and meetings. */
export const TRANSCRIPTION_SOURCES = ['whatsapp', 'files', 'meetings'] as const
export type TranscriptionSource = (typeof TRANSCRIPTION_SOURCES)[number]

export type TranscriptionPreference = {
  /** As saved: a name this server does not offer stays as it is, so it is refused, not swapped. */
  provider: string
  sources: Record<TranscriptionSource, boolean>
}

export const DEFAULT_TRANSCRIPTION_PREFERENCE: TranscriptionPreference = {
  provider: 'mamute',
  sources: { whatsapp: true, files: true, meetings: true },
}

type PreferenceDoc = {
  _id: string
  provider?: unknown
  sources?: unknown
  updatedAt: Date
}

export const transcriptionPreferences = () =>
  db().collection<PreferenceDoc>('mexerica_transcription_preferences')

export const preferenceBody = z
  .object({
    provider: z.enum(TRANSCRIPTION_PROVIDERS).optional(),
    sources: z
      .object({
        whatsapp: z.boolean().optional(),
        files: z.boolean().optional(),
        meetings: z.boolean().optional(),
      })
      .strict()
      .optional(),
  })
  .strict()

/** A saved record, each missing or broken value read as its default. */
export function readPreference(stored: unknown): TranscriptionPreference {
  const doc = stored && typeof stored === 'object' ? (stored as Record<string, unknown>) : {}
  const sources = doc.sources && typeof doc.sources === 'object' ? doc.sources : {}
  const flag = (name: TranscriptionSource) => {
    const value = (sources as Record<string, unknown>)[name]

    return typeof value === 'boolean' ? value : DEFAULT_TRANSCRIPTION_PREFERENCE.sources[name]
  }

  return {
    provider:
      typeof doc.provider === 'string' && doc.provider
        ? doc.provider
        : DEFAULT_TRANSCRIPTION_PREFERENCE.provider,
    sources: { whatsapp: flag('whatsapp'), files: flag('files'), meetings: flag('meetings') },
  }
}

/** The providers the operator lets people pick, in a fixed order. */
export function offeredProviders(
  list: readonly string[] = config.mexericaVoice.transcriptionProviders ??
    DEFAULT_TRANSCRIPTION_PROVIDERS,
): TranscriptionProvider[] {
  return TRANSCRIPTION_PROVIDERS.filter((provider) => list.includes(provider))
}

export type ProviderChoice =
  | { ok: true; provider: TranscriptionProvider }
  | { ok: false; code: 'transcription_source_off' | 'transcription_provider_unavailable' }

/** The provider this person's media from `source` goes to, or why none may take it. */
export function providerFor(
  preference: TranscriptionPreference,
  source: TranscriptionSource,
  offered: readonly TranscriptionProvider[] = offeredProviders(),
): ProviderChoice {
  if (!preference.sources[source]) return { ok: false, code: 'transcription_source_off' }
  const provider = offered.find((name) => name === preference.provider)

  return provider
    ? { ok: true, provider }
    : { ok: false, code: 'transcription_provider_unavailable' }
}

export async function preferenceOf(userId: string): Promise<TranscriptionPreference> {
  return readPreference(await transcriptionPreferences().findOne({ _id: userId }))
}

/** Saves only what changed; the answer is the whole choice as it now reads. */
export async function savePreference(
  userId: string,
  change: z.infer<typeof preferenceBody>,
  now: Date,
): Promise<TranscriptionPreference> {
  const set: Record<string, unknown> = { updatedAt: now }

  if (change.provider) set.provider = change.provider
  for (const [name, value] of Object.entries(change.sources ?? {})) {
    if (typeof value === 'boolean') set[`sources.${name}`] = value
  }
  const saved = await transcriptionPreferences().findOneAndUpdate(
    { _id: userId },
    { $set: set },
    { upsert: true, returnDocument: 'after' },
  )

  return readPreference(saved)
}

export const deletePreference = (userId: string) =>
  transcriptionPreferences().deleteOne({ _id: userId })

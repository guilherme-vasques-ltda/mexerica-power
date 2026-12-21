import { randomUUID } from 'node:crypto'

import { bodyLimit } from 'hono/body-limit'
import { MongoServerError } from 'mongodb'

import { AppError } from '@/lib/errors'
import { mongoTranscriptionKeyStore } from '@/mexerica/transcription/key-store'

import { ACCOUNT_VOICE_PROVIDERS } from './account-voices'
import { areaConflict, areaRevision } from './bot-voice-areas'
import { accountDeletionRequested } from './key-store'
import { speechChoiceFor, voicePreferenceCollection } from './speech-voices'
import { onlyReserveFields, reserveInvalid, reserveView, sentReserve } from './voice-reserve'

import type { AccountVoices } from './account-voices'
import type { VoiceCapabilities, VoiceProvider } from './capabilities'
import type { KeyProvider, VoiceKeyStore } from './keys'
import type { VoiceApp, VoiceRouteDeps } from './routes'
import type { ReserveArea, ReserveEntry, ReserveProvider } from './voice-reserve'

export type AccountReserveEntry<A extends ReserveArea> = {
  value: ReserveEntry<A> | null
  revision: string
}
export type AccountReserveFields = { [A in ReserveArea]?: AccountReserveEntry<A> }

export type ReservePreferences = {
  read<A extends ReserveArea>(userId: string, area: A): Promise<AccountReserveEntry<A>>
  save<A extends ReserveArea>(
    userId: string,
    area: A,
    value: ReserveEntry<A> | null,
    revision: string,
  ): Promise<AccountReserveEntry<A>>
}

export function mongoReservePreferences(
  deletionRequested = accountDeletionRequested,
): ReservePreferences {
  return {
    async read(userId, area) {
      const row = await voicePreferenceCollection().findOne(
        { _id: userId },
        { projection: { reserve: 1 } },
      )

      return (
        (row?.reserve?.[area] as AccountReserveEntry<typeof area> | undefined) ?? {
          value: null,
          revision: '0',
        }
      )
    },
    async save(userId, area, value, revision) {
      const collection = voicePreferenceCollection()
      const path = `reserve.${area}`
      const filter = {
        _id: userId,
        [`${path}.revision`]: revision === '0' ? { $exists: false } : revision,
      }
      const entry = { value, revision: randomUUID() }
      const updated = await collection
        .updateOne(
          filter,
          { $set: { [path]: entry, updatedAt: new Date() } },
          { upsert: revision === '0' },
        )
        .catch((error: unknown) => {
          if (!(error instanceof MongoServerError) || error.code !== 11000) throw error
          throw areaConflict()
        })

      if (!updated.matchedCount && !updated.upsertedCount) throw areaConflict()
      if (await deletionRequested(userId)) {
        await collection.deleteOne({ _id: userId })
        throw new AppError(409, 'account_deletion_pending', 'This account is being deleted')
      }

      return entry
    },
  }
}

export async function reserveWorkingKey(
  store: Pick<VoiceKeyStore, 'get'>,
  userId: string,
  provider: KeyProvider,
) {
  const stored = await store.get(userId, provider)

  if (stored?.status !== 'ok')
    throw new AppError(409, 'voice_key_missing', 'Save a working key for this provider first')

  return stored
}

export async function checkReserveVoice(
  account: AccountVoices | undefined,
  userId: string,
  choice: { provider: VoiceProvider; voice: string },
  allowDefault = false,
) {
  if (!ACCOUNT_VOICE_PROVIDERS.includes(choice.provider)) return choice.voice
  const voices = await (account?.(userId, choice.provider) ?? Promise.resolve([]))

  if (!choice.voice && allowDefault) {
    const first = voices[0]

    if (!first) throw new AppError(422, 'voice_voice_unavailable', 'The account has no voices')

    return first.id
  }
  if (!voices.some((voice) => voice.id === choice.voice))
    throw new AppError(422, 'voice_choice_invalid', 'This voice is not in your account')

  return choice.voice
}

const requestLimit = bodyLimit({
  maxSize: 4 * 1024,
  onError: () => {
    throw new AppError(413, 'payload_too_large', 'The voice reserve request is too large')
  },
})

export function mountReservePreferences(
  app: VoiceApp,
  deps: VoiceRouteDeps,
  offer: () => VoiceCapabilities | undefined,
  account: AccountVoices,
) {
  const { reservePreferences } = deps

  if (!reservePreferences) return
  const transcriptionKeys = deps.dictationKeys ?? mongoTranscriptionKeyStore()
  const areaOf = (raw: string) => {
    if (raw === 'readAloud' || raw === 'dictation') return raw
    throw new AppError(404, 'not_found', 'Voice reserve area not found')
  }
  const present = <A extends ReserveArea>(area: A, entry: AccountReserveEntry<A>) => ({
    revision: entry.revision,
    value: reserveView(area, entry.value, offer()?.reserve),
  })

  app.get('/reserve/:area', async (c) => {
    const area = areaOf(c.req.param('area'))

    return c.json(present(area, await reservePreferences.read(c.get('userId'), area)))
  })
  app.patch('/reserve/:area', requestLimit, async (c) => {
    const area = areaOf(c.req.param('area'))
    const userId = c.get('userId')
    const body = onlyReserveFields(await c.req.json().catch(() => null), ['value', 'ifRevision'])
    const revision = areaRevision(body.ifRevision)
    const voice = offer()

    if (body.value !== null && !voice?.reserve?.[area]) throw reserveInvalid()
    const value = voice ? sentReserve(area, body.value, voice, deps.now()) : null

    if (value) {
      const keyFor = (provider: ReserveProvider) =>
        reserveWorkingKey(
          provider === 'deepgram' ? transcriptionKeys : deps.store,
          userId,
          provider,
        )

      await keyFor(value.primaryProvider)
      await keyFor(value.choice.provider)
      if (area === 'readAloud' && value.primaryProvider === 'elevenlabs') {
        const picked = await speechChoiceFor(deps.choices, userId, 'elevenlabs', null)

        await checkReserveVoice(
          account,
          userId,
          { provider: 'elevenlabs', voice: picked.voice },
          true,
        )
      }
      if ('voice' in value.choice) await checkReserveVoice(account, userId, value.choice)
    }

    return c.json(present(area, await reservePreferences.save(userId, area, value, revision)))
  })
}

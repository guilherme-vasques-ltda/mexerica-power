// One audio tool call of a Bot: a slot of the Bot's day, the maker's key, the provider, and the file
// kept in the Bot's own space. Whatever fails, the answer is one of our codes, never the key.
import { AppError } from '@/lib/errors'

import { usageDay } from './store'

import type { AudioUsageStore } from './store'
import type { AudioTool } from './limits'
import type { VoiceKeySealer, VoiceKeyStore } from '../keys'
import type { StorageBot } from '@/mexerica/bot-storage/bots'

export type SavedAudio = { file: Record<string, unknown>; url: string; expiresAt: string }

export type AudioRunDeps = {
  usage: AudioUsageStore
  keys: Pick<VoiceKeyStore, 'get' | 'mark'>
  sealer: Pick<VoiceKeySealer, 'open'>
  now: () => Date
  dailyLimit: () => number
  save: (bot: StorageBot, audio: { name: string; bytes: Uint8Array }) => Promise<SavedAudio>
}

export type AudioOutcome =
  { ok: true; saved: SavedAudio } | { ok: false; code: string; message: string }

const stamp = (at: Date) => at.toISOString().slice(0, 16).replace('T', '-').replace(':', 'h')

/** Failures that leave no doubt the provider made nothing: refused before or by the provider. */
const NOTHING_MADE = new Set([
  'voice_key_missing',
  'voice_key_invalid',
  'voice_provider_no_credit',
  'voice_provider_limited',
  'voice_voice_unavailable',
  'voice_audio_file_missing',
  'voice_audio_type_unsupported',
  'voice_audio_input_too_large',
])

/**
 * Whether a failed call surely made no audio: refused before it was sent, or by the provider with a
 * 4xx. A 5xx, a timeout or anything unclear counts as made.
 */
export function madeNothing(error: unknown): boolean {
  const { code, cause } = (error ?? {}) as { code?: unknown; cause?: unknown }
  const status = (cause as { providerStatus?: unknown } | undefined)?.providerStatus

  return (
    (typeof code === 'string' && NOTHING_MADE.has(code)) ||
    (typeof status === 'number' && status >= 400 && status < 500)
  )
}

/** An error worth telling the Bot: one of our codes with its plain message, or a generic failure. */
export function outcomeOf(error: unknown): AudioOutcome {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown }

  if (typeof code === 'string' && typeof message === 'string' && /^[a-z_]+$/u.test(code))
    return { ok: false, code, message }

  return { ok: false, code: 'voice_audio_failed', message: 'The audio could not be made' }
}

const NOT_SAVED: AudioOutcome = {
  ok: false,
  code: 'voice_audio_not_saved',
  message: "The audio was made but could not be saved; it counts toward today's limit",
}

/** The maker's key, opened, and the provider's audio; a refused key is marked as stopped working. */
async function generate(
  deps: AudioRunDeps,
  bot: StorageBot,
  work: (key: string) => Promise<Uint8Array>,
): Promise<Uint8Array> {
  const stored = await deps.keys.get(bot.userId, 'elevenlabs')

  if (stored?.status !== 'ok')
    throw new AppError(
      409,
      'voice_key_missing',
      'The Bot maker has no working key for this service',
    )

  return work(deps.sealer.open(stored.secret)).catch(async (error: unknown) => {
    if ((error as { code?: unknown }).code === 'voice_key_invalid')
      await deps.keys.mark(bot.userId, 'elevenlabs', stored.revision, 'invalid', deps.now())
    throw error
  })
}

/**
 * Runs `work` with the maker's ElevenLabs key, within the Bot's daily limit. The slot is given back
 * only when the provider surely made nothing; audio that was made counts, even if it is not saved.
 */
export async function runAudio(
  deps: AudioRunDeps,
  bot: StorageBot,
  tool: AudioTool,
  prefix: string,
  work: (key: string) => Promise<Uint8Array>,
): Promise<AudioOutcome> {
  const at = deps.now()
  const day = usageDay(at)
  const usageBot = { botId: bot.sessionId, teamId: bot.teamId, payerUserId: bot.userId }

  if (!(await deps.usage.reserve(usageBot, day, deps.dailyLimit())))
    return {
      ok: false,
      code: 'voice_audio_daily_limit',
      message: 'This Bot reached its audio limit for today; try again tomorrow',
    }
  let bytes: Uint8Array

  try {
    bytes = await generate(deps, bot, work)
  } catch (error) {
    await deps.usage.settle(bot.sessionId, day, tool, !madeNothing(error))

    return outcomeOf(error)
  }
  await deps.usage.settle(bot.sessionId, day, tool, true)

  try {
    return { ok: true, saved: await deps.save(bot, { name: `${prefix}-${stamp(at)}.mp3`, bytes }) }
  } catch {
    return NOT_SAVED
  }
}

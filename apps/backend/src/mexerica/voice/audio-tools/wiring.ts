// The audio tool module with the server's own stores, keys and the Bot's storage.
import { config } from '@/config'
import { decryptLinearSecret } from '@/lib/byos/secrets'
import { AppError } from '@/lib/errors'
import { botOfConversation } from '@/mexerica/bot-storage/bots'
import { storageContext } from '@/mexerica/bot-storage/context'
import { botSpace, createPendingFile, publicFile, receiveFile } from '@/mexerica/bot-storage/files'
import { objectUrl, signStorageTicket } from '@/mexerica/bot-storage/ticket'
import { storedMedia } from '@/mexerica/transcription/media-source'

import { mongoVoiceKeyStore } from '../key-store'
import { readCapped } from '../speech'
import { mongoSpeechChoiceStore } from '../speech-voices'

import { AUDIO_INPUT_MAX_BYTES } from './limits'
import { audioToolModuleWith } from './module'
import { botRecordingCheck, inputTooLarge } from './recording'
import { mongoAudioToolsStore, mongoAudioUsageStore } from './store'

import type { AudioModuleDeps } from './module'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { StorageBot } from '@/mexerica/bot-storage/bots'

const GENERATED = 'gerados/audio'

/** Keeps the audio in the Bot's own space, paid like any of its files, with a short link to it. */
export async function saveAudio(bot: StorageBot, audio: { name: string; bytes: Uint8Array }) {
  const ctx = storageContext()
  const pending = await createPendingFile(ctx, await botSpace(bot), {
    folder: GENERATED,
    name: audio.name,
    size: audio.bytes.byteLength,
    contentType: 'audio/mpeg',
    origin: { kind: 'agent' },
    createdBy: { botSessionId: bot.sessionId },
  })
  const stored = await receiveFile(ctx, pending._id, new Blob([Buffer.from(audio.bytes)]).stream())
  const { ticket, expiresAt } = signStorageTicket(stored._id, 'get')

  return { file: publicFile(stored), url: objectUrl(ticket), expiresAt: expiresAt.toISOString() }
}

const audioMissing = (message: string) => new AppError(404, 'voice_audio_file_missing', message)

/** A recording of the Bot's own files, checked before any of it is read. */
export async function botRecording(bot: StorageBot, fileId: string) {
  const file = await storedMedia(bot, fileId).catch(() => {
    throw new AppError(404, 'voice_audio_file_missing', 'No such recording in your files')
  })
  const contentType = botRecordingCheck(file)
  const bytes = await readCapped(await file.open(), AUDIO_INPUT_MAX_BYTES).catch(() => {
    throw inputTooLarge()
  })

  return { bytes, contentType }
}

const defaults = (): AudioModuleDeps => ({
  settings: () => config.mexericaVoice,
  storageOn: () => config.mexericaBotStorage.enabled,
  bot: botOfConversation,
  choices: mongoAudioToolsStore(),
  speechChoices: mongoSpeechChoiceStore(),
  usage: mongoAudioUsageStore(),
  keys: mongoVoiceKeyStore(),
  sealer: { open: decryptLinearSecret },
  upstream: fetch,
  now: () => new Date(),
  dailyLimit: () => config.mexericaVoice.audioToolsDailyLimit ?? 20,
  save: saveAudio,
  recording: botRecording,
})

export function voiceAudioToolModule(ctx: PreviewToolContext): Promise<PreviewToolModule> {
  return audioToolModuleWith(ctx, defaults())
}

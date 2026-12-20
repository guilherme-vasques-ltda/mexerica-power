// The audio tools a Bot gets (MEP-945), ElevenLabs first. They appear only while the server offers
// them, the Bot's maker turned the service on for this Bot and has a key; the maker always pays,
// whoever talks to the Bot. A clean-up reads only the Bot's own files, and only for its maker.
import { z } from 'zod'

import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { toolError, toolResult } from '@/lib/mcp/protocol'

import { speechChoiceOf } from '../speech-voices'

import { botAllowed } from './choice'
import { accountVoice, cleanAudio, soundEffect, speak } from './elevenlabs'
import { AUDIO_GUIDE } from './guide'
import { AUDIO_EFFECT_MAX_CHARS, AUDIO_EFFECT_SECONDS, AUDIO_SPEECH_MAX_CHARS } from './limits'
import { runAudio } from './run'

import type { AudioToolsChoice } from './choice'
import type { AudioRunDeps, AudioOutcome } from './run'
import type { AudioToolsStore } from './store'
import type { Upstream } from '../keys'
import type { SpeechChoiceStore } from '../speech-voices'
import type { MexericaVoiceSettings } from '@/config/mexerica-voice'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { StorageBot } from '@/mexerica/bot-storage/bots'
import type { ToolResult } from '@/lib/mcp/protocol'

export type AudioModuleDeps = AudioRunDeps & {
  settings: () => MexericaVoiceSettings
  storageOn: () => boolean
  bot: (sessionId: string, teamId: string) => Promise<StorageBot | null>
  choices: Pick<AudioToolsStore, 'read'>
  speechChoices: Pick<SpeechChoiceStore, 'saved'>
  upstream: Upstream
  /** A recording of the Bot's own files, checked and read whole. */
  recording: (
    bot: StorageBot,
    fileId: string,
  ) => Promise<{ bytes: Uint8Array; contentType: string }>
}

const speechInput = z
  .object({
    text: z.string().trim().min(1).max(AUDIO_SPEECH_MAX_CHARS),
    voice: z.string().trim().min(1).max(100).optional(),
  })
  .strict()
const effectInput = z
  .object({
    description: z.string().trim().min(1).max(AUDIO_EFFECT_MAX_CHARS),
    seconds: z.number().min(AUDIO_EFFECT_SECONDS.min).max(AUDIO_EFFECT_SECONDS.max).optional(),
    loop: z.boolean().optional(),
  })
  .strict()
const cleanInput = z.object({ fileId: z.string().trim().min(1).max(128) }).strict()
const guideInput = z.object({}).strict()

const PAYS = "It spends credit on the ElevenLabs account of the Bot's maker, within a daily limit."
const SAVED = 'The audio is saved in your files (gerados/audio) and comes with a 10-minute link.'

const SPEECH = {
  name: 'voice_speech',
  description: `Read a text aloud (up to ${String(AUDIO_SPEECH_MAX_CHARS)} characters) with an existing voice of the account; pass voice (name or id) only when asked for one. ${SAVED} ${PAYS}`,
  inputSchema: toolInputJsonSchema(speechInput),
}
const EFFECT = {
  name: 'voice_sound_effect',
  description: `Make a sound effect from a short description (up to ${String(AUDIO_EFFECT_MAX_CHARS)} characters), optionally of a set length in seconds (${String(AUDIO_EFFECT_SECONDS.min)} to ${String(AUDIO_EFFECT_SECONDS.max)}). ${SAVED} ${PAYS}`,
  inputSchema: toolInputJsonSchema(effectInput),
}
const CLEAN = {
  name: 'voice_clean_audio',
  description: `Take the background noise out of an audio recording kept in your files (fileId), up to 25 MB. ${SAVED} ${PAYS}`,
  inputSchema: toolInputJsonSchema(cleanInput),
}
const GUIDE = {
  name: 'voice_audio_guide',
  description: 'How and when to use the audio tools. Read it before your first audio call.',
  inputSchema: toolInputJsonSchema(guideInput),
}

const EMPTY: PreviewToolModule = { definitions: [], handlers: () => ({}) }

function answer(outcome: AudioOutcome): ToolResult {
  if (!outcome.ok) return toolError(`${outcome.code}: ${outcome.message}`)

  return toolResult({ ...outcome.saved, note: 'Share the link or the file name with the person.' })
}

function parse<T>(schema: z.ZodType<T>, args: unknown): T | null {
  const parsed = schema.safeParse(args)

  return parsed.success ? parsed.data : null
}

const invalid = () =>
  toolError('voice_audio_input_invalid: the input is missing, too long or out of range')

/** Whether the person driving the turn is the Bot's maker, in the Bot or their own chat with it. */
const makerTurn = (bot: StorageBot, ctx: PreviewToolContext) =>
  ctx.userId === bot.userId && (ctx.conversationOwnerUserId ?? ctx.userId) === bot.userId

function handlers(
  bot: StorageBot,
  ctx: PreviewToolContext,
  deps: AudioModuleDeps,
  choice: AudioToolsChoice,
) {
  const has = (tool: AudioToolsChoice['tools'][number]) => choice.tools.includes(tool)

  return {
    ...(has('speech') && {
      voice_speech: async (args: Record<string, unknown>) => {
        const input = parse(speechInput, args)

        if (!input) return invalid()

        return answer(
          await runAudio(deps, bot, 'speech', 'fala', async (key) => {
            const saved = speechChoiceOf(
              'elevenlabs',
              (await deps.speechChoices.saved(bot.userId)).elevenlabs,
            )
            const voice =
              !input.voice && saved.voice
                ? saved.voice
                : (await accountVoice(key, input.voice ?? '', deps.upstream)).id

            return speak(key, input.text, { ...saved, voice }, deps.upstream)
          }),
        )
      },
    }),
    ...(has('sound_effects') && {
      voice_sound_effect: async (args: Record<string, unknown>) => {
        const input = parse(effectInput, args)

        if (!input) return invalid()

        return answer(
          await runAudio(deps, bot, 'sound_effects', 'efeito', (key) =>
            soundEffect(
              key,
              { text: input.description, seconds: input.seconds, loop: input.loop },
              deps.upstream,
            ),
          ),
        )
      },
    }),
    ...(has('clean_audio') && {
      voice_clean_audio: async (args: Record<string, unknown>) => {
        const input = parse(cleanInput, args)

        if (!input) return invalid()
        if (!makerTurn(bot, ctx))
          return toolError('voice_audio_owner_only: only the Bot maker may clean a file of the Bot')

        return answer(
          await runAudio(deps, bot, 'clean_audio', 'audio-limpo', async (key) =>
            cleanAudio(key, await deps.recording(bot, input.fileId), deps.upstream),
          ),
        )
      },
    }),
    ...(choice.skill && {
      voice_audio_guide: () => Promise.resolve(toolResult({ guide: AUDIO_GUIDE })),
    }),
  }
}

/** The audio tools this conversation's Bot may use now; none outside a Bot or with nothing on. */
export async function audioToolModuleWith(
  ctx: PreviewToolContext,
  deps: AudioModuleDeps,
): Promise<PreviewToolModule> {
  const settings = deps.settings()

  if (!settings.enabled || !settings.audioTools || !deps.storageOn()) return EMPTY
  const bot = await deps.bot(ctx.sessionId, ctx.teamId)

  if (!bot) return EMPTY
  const choice = await deps.choices.read(bot.userId, 'elevenlabs')

  if (!botAllowed(choice, bot.sessionId)) return EMPTY
  if ((await deps.keys.get(bot.userId, 'elevenlabs'))?.status !== 'ok') return EMPTY

  return {
    definitions: [
      ...(choice.tools.includes('speech') ? [SPEECH] : []),
      ...(choice.tools.includes('sound_effects') ? [EFFECT] : []),
      ...(choice.tools.includes('clean_audio') ? [CLEAN] : []),
      ...(choice.skill ? [GUIDE] : []),
    ],
    handlers: (current) => handlers(bot, current, deps, choice),
  }
}

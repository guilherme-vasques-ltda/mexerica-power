// The bot's transcription and translation tools (MEP-191 T8). Each appears only while the server
// offers it, something can pay (the bot owner's own key or the operator's) and the owner turned it
// on for this bot. The bot's owner always pays, whoever talks to the bot.
import { z } from 'zod'

import { config } from '@/config'
import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { botOfConversation } from '@/mexerica/bot-storage/bots'
import { OUTSIDE } from '@/mexerica/bot-storage/tools'

import { readBotTools } from './bot-tools'
import { mongoTranscriptionKeyStore } from './key-store'
import { MAX_TARGETS } from './mamute-translations'
import { attachmentMedia, storedMedia } from './media-source'
import { TRANSCRIPTION_PROVIDERS } from './preferences'
import { defaultTranscribeDeps, transcribeMedia } from './transcribe-media'
import { translate } from './translate'

import type { BotTools } from './bot-tools'
import type { MediaFile } from './media-source'
import type { TranscribeDeps } from './transcribe-media'
import type { TranslateDeps } from './translate'
import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { StorageBot } from '@/mexerica/bot-storage/bots'
import type { UsageContext } from '@/mexerica/metering/sources'
import type { ToolResult } from '@/lib/mcp/protocol'

export type BotToolDeps = {
  settings?: () => MexericaTranscriptionSettings
  hasOwnKey?: (userId: string) => Promise<boolean>
  bot?: (sessionId: string, teamId: string) => Promise<StorageBot | null>
  chosen?: (botId: string, ownerId: string) => Promise<BotTools>
  translate?: TranslateDeps
  transcribe?: TranscribeDeps
  media?: (bot: StorageBot, ctx: PreviewToolContext, input: TranscribeInput) => Promise<MediaFile>
}

const translateInput = z
  .object({
    text: z.string().optional(),
    vtt: z.string().optional(),
    source: z.string().max(35).optional(),
    targets: z.array(z.string().max(35)).min(1).max(MAX_TARGETS),
  })
  .strict()
const transcribeInput = z
  .object({
    attachment: z
      .object({ groupId: z.string().max(64), fileName: z.string().max(1024).optional() })
      .strict()
      .optional(),
    fileId: z.string().trim().min(1).max(128).optional(),
  })
  .strict()
  .refine((input) => (input.attachment === undefined) !== (input.fileId === undefined))

type TranscribeInput = z.infer<typeof transcribeInput>

const TRANSLATE = {
  name: 'translate_text',
  description: `Translate text or WebVTT subtitles into up to ${String(MAX_TARGETS)} languages (ISO 639-1 codes, e.g. "en"). Pass exactly one of text or vtt, with its source language. For a document, extract its text first. The bot's owner pays; on an error code such as translation_quota_exceeded, tell the person what it means. ${OUTSIDE}`,
  inputSchema: toolInputJsonSchema(translateInput),
}
const TRANSCRIBE = {
  name: 'transcribe_media',
  description: `Transcribe an audio or video file to text, with its language and length. Pass attachment (the transfer group id of a file sent in this conversation, and fileName when it holds several) or fileId (a file of your own storage). The bot's owner pays; on an error code such as transcription_quota_exceeded, tell the person what it means. ${OUTSIDE}`,
  inputSchema: toolInputJsonSchema(transcribeInput),
}

const EMPTY: PreviewToolModule = { definitions: [], handlers: () => ({}) }

/** Any own key offers the tools; a call then fails clearly without the picked provider's key. */
const hasOwnKey = async (userId: string) =>
  (
    await Promise.all(
      TRANSCRIPTION_PROVIDERS.map((provider) => mongoTranscriptionKeyStore().get(userId, provider)),
    )
  ).some(Boolean)

/** A file posted in this conversation, or, for the owner driving the turn, one of their bot's storage. */
async function mediaOf(bot: StorageBot, ctx: PreviewToolContext, input: TranscribeInput) {
  if (input.attachment) {
    return attachmentMedia(ctx, input.attachment.groupId, input.attachment.fileName)
  }
  const owner = ctx.conversationOwnerUserId ?? ctx.userId

  if (bot.userId !== owner || ctx.userId !== owner) {
    throw Object.assign(new Error('owner only'), { code: 'transcription_media_not_found' })
  }

  return storedMedia(bot, input.fileId ?? '')
}

const codeOf = (error: unknown) => {
  const code = (error as { code?: unknown } | null)?.code

  if (typeof code === 'string') return code
  throw error
}

function parse<T>(schema: z.ZodType<T>, args: unknown): T | ToolResult {
  const parsed = schema.safeParse(args)

  return parsed.success ? parsed.data : toolError('translation_request_invalid: invalid input')
}

const isError = (value: unknown): value is ToolResult =>
  typeof value === 'object' && value !== null && 'isError' in value

/** The Bot and who asked, for the usage record; the Bot's owner pays. */
const usageOf = (bot: StorageBot, ctx: PreviewToolContext): UsageContext => ({
  teamId: bot.teamId,
  botId: bot.sessionId,
  actorUserId: ctx.userId,
})

function handlers(bot: StorageBot, ctx: PreviewToolContext, deps: BotToolDeps, tools: BotTools) {
  return {
    ...(tools.translation && {
      translate_text: async (args: Record<string, unknown>) => {
        const input = parse(translateInput, args)

        if (isError(input)) return input
        const result = await translate(
          { ...input, userId: bot.userId },
          deps.translate,
          usageOf(bot, ctx),
        )

        if (!result.ok) return toolError(result.code)
        const { translations, characters, billedCharacters } = result

        return toolResult({ translations, characters, billedCharacters, note: OUTSIDE })
      },
    }),
    ...(tools.transcription && {
      transcribe_media: async (args: Record<string, unknown>) => {
        const parsed = transcribeInput.safeParse(args)

        if (!parsed.success) return toolError('transcription_media_invalid: invalid input')
        let file: MediaFile

        try {
          file = await (deps.media ?? mediaOf)(bot, ctx, parsed.data)
        } catch (error) {
          return toolError(codeOf(error))
        }
        const result = await transcribeMedia(
          bot.userId,
          file,
          deps.transcribe ?? defaultTranscribeDeps(),
          usageOf(bot, ctx),
        )

        if (!result.ok) return toolError(result.code)
        const { text, language, seconds } = result

        return toolResult({ text, language, seconds, note: OUTSIDE })
      },
    }),
  }
}

/** The tools this conversation's bot may use now; none outside a bot or with nothing on. */
export async function transcriptionToolModule(
  ctx: PreviewToolContext,
  deps: BotToolDeps = {},
): Promise<PreviewToolModule> {
  const settings = (deps.settings ?? (() => config.mexericaTranscription))()

  if (!settings.enabled) return EMPTY
  const bot = await (deps.bot ?? botOfConversation)(ctx.sessionId, ctx.teamId)

  if (!bot) return EMPTY
  const chosen = await (deps.chosen ?? readBotTools)(bot.sessionId, bot.userId)
  const tools = {
    transcription: chosen.transcription && settings.uploadHosts.length > 0,
    translation: chosen.translation && Boolean(settings.translation),
  }

  if (!tools.transcription && !tools.translation) return EMPTY
  if (!settings.managedKey && !(await (deps.hasOwnKey ?? hasOwnKey)(bot.userId))) return EMPTY

  return {
    definitions: [
      ...(tools.transcription ? [TRANSCRIBE] : []),
      ...(tools.translation ? [TRANSLATE] : []),
    ],
    handlers: (current) => handlers(bot, current, deps, tools),
  }
}

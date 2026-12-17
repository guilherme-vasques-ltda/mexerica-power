// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { config } from '@/config'
import { isTeamAllowedGlobalRecall } from '@/config/meetings'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { hasTeamRecallByok } from '@/lib/meetings/byok-store'
import { meetingJoinExposed } from '@/lib/meetings/join-availability'
import {
  chatInMeeting,
  joinMeeting,
  leaveMeetingTask,
  readMeetingTranscript,
  speakInMeeting,
} from '@/lib/meetings/meetings'
import { MEETING_SPEECH_MAX_CHARS } from '@/lib/meetings/voice-output'
import { logEvent } from '@/lib/observability'
import { meetingJoinsPausedError } from '@/mexerica/meeting-maintenance'
import { withMeetingTranscriptNote } from '@/mexerica/outside-content'

import { toolInputJsonSchema } from './ai-sdk-adapter'
import { approvedFirst } from './local-cua-approval'

import type { PreviewToolContext, PreviewToolModule } from '../preview-tool-context'

const label = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .describe('Short step label in the conversation language.')
const join = z
  .object({
    label,
    url: z.string().url().describe('The meeting link, e.g. https://meet.google.com/abc-defg-hij.'),
    brief: z
      .string()
      .trim()
      .min(1)
      .max(3000)
      .optional()
      .describe('What to do in the call and what to know for it; never include credentials.'),
    language: z
      .string()
      .trim()
      .min(2)
      .max(16)
      .optional()
      .describe(
        'Optional speech-to-text language (default "multi" covers 9 of 10 Mexerica locales on Deepgram Nova-3; pass "zh-TW" explicitly for Traditional Mandarin or any BCP-47 code like "pt-BR", "en", "es", "fr", "id", "ja", "ko", "th", "zh-CN").',
      ),
    voiceMode: z
      .boolean()
      .optional()
      .describe(
        'When true, the bot stays mute until directly called and replies aloud concisely via meeting_speak (Google TTS + Recall output_audio, with automatic chat fallback). Defaults to false.',
      ),
  })
  .strict()
const chat = z.object({ label, text: z.string().trim().min(1).max(4096) }).strict()
const speak = z
  .object({
    label,
    text: z
      .string()
      .trim()
      .min(1)
      .max(MEETING_SPEECH_MAX_CHARS * 2)
      .describe(
        'Concise spoken reply (~20 seconds / up to 350 characters). Automatically trimmed on a clean boundary and falls back to meeting_chat if voice output fails.',
      ),
    locale: z
      .string()
      .trim()
      .min(2)
      .max(16)
      .optional()
      .describe('Optional BCP-47 locale for Google TTS pronunciation (defaults to caller locale).'),
  })
  .strict()
const leave = z
  .object({
    label,
    threadId: z
      .string()
      .uuid()
      .optional()
      .describe("The threadId meeting_join returned; omit inside the meeting's own Task."),
  })
  .strict()

// A refusal is the answer the agent needs, so it gets the reason; the log is for us.
function answer(tool: string, work: Promise<unknown>) {
  return work.then(toolResult, (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error)

    logEvent('warn', 'meeting.tool_failed', { tool, error_message: message })

    return toolError(message)
  })
}

/** Off unless this server has Recall.ai set up (and allowed for the team) or BYOK is enabled. */
export function meetingToolModule(
  ctx?: Pick<PreviewToolContext, 'teamId'>,
  options?: { forceEnable?: boolean },
): PreviewToolModule {
  const recall = config.meetings.recall

  if (!options?.forceEnable && (!recall || (ctx && !isTeamAllowedGlobalRecall(ctx.teamId, recall))))
    return { definitions: [], handlers: () => ({}) }

  const joinsPaused = config.meetings.newJoinsPaused

  return approvedFirst(
    {
      definitions: [
        {
          name: 'meeting_join',
          description:
            'Join a Google Meet, Zoom or Teams call as your Bot (a Task joins as the Bot above it). ' +
            'Always requires explicit human approval before joining, even if suggested by a bot. ' +
            'Use it when the user asks you to join a meeting. It starts a Task under your Bot for ' +
            'the call: that Task hears what people say and types in the meeting chat, never aloud, ' +
            'and keeps the transcript once the call is over. It does not see this conversation, so ' +
            'put what it should do there in brief; send_message_to_thread reaches it later. The ' +
            'host may have to admit it. Call meeting_leave when asked to leave.',
          inputSchema: toolInputJsonSchema(join),
        },
        {
          name: 'meeting_chat',
          description:
            'Type in the chat of the call this Task is in. Only the Task meeting_join started has one.',
          inputSchema: toolInputJsonSchema(chat),
        },
        {
          name: 'meeting_speak',
          description:
            'Speak a concise reply (~20 seconds / <= 350 chars) aloud in the live call via Google TTS + Recall output_audio. Use only when directly called in voice mode or explicitly asked by your owner. Automatically suppresses self-echo wakes and falls back to meeting_chat if audio fails.',
          inputSchema: toolInputJsonSchema(speak),
        },
        {
          name: 'meeting_leave',
          description:
            'Leave a call joined with meeting_join. Its Task stays, with the transcript. ' +
            'Stopping that Task leaves the call too.',
          inputSchema: toolInputJsonSchema(leave),
        },
        {
          name: 'meeting_transcript_read',
          description:
            'Read the chronological transcript segments buffered for this meeting Task (speech and chat).',
          inputSchema: toolInputJsonSchema(leave),
        },
      ].filter(({ name }) => meetingJoinExposed(joinsPaused) || name !== 'meeting_join'),
      handlers: (toolCtx) => ({
        meeting_join: async (args) => {
          if (config.meetings.newJoinsPaused)
            return toolError(meetingJoinsPausedError(toolCtx.locale).message)
          const parsed = join.safeParse(args)

          if (!parsed.success) return toolError(parsed.error.message)

          return answer(
            'meeting_join',
            joinMeeting(toolCtx, parsed.data.url, parsed.data.brief, {
              ...(parsed.data.language ? { language: parsed.data.language } : {}),
              ...(parsed.data.voiceMode ? { voiceMode: true } : {}),
            }),
          )
        },
        meeting_chat: async (args) => {
          const parsed = chat.safeParse(args)

          if (!parsed.success) return toolError(parsed.error.message)

          return answer(
            'meeting_chat',
            chatInMeeting(toolCtx, parsed.data.text).then(() => ({ sent: true })),
          )
        },
        meeting_speak: async (args) => {
          const parsed = speak.safeParse(args)

          if (!parsed.success) return toolError(parsed.error.message)

          return answer(
            'meeting_speak',
            speakInMeeting(toolCtx, parsed.data.text, { locale: parsed.data.locale }),
          )
        },
        meeting_leave: async (args) => {
          const parsed = leave.safeParse(args)

          if (!parsed.success) return toolError(parsed.error.message)

          return answer(
            'meeting_leave',
            leaveMeetingTask(toolCtx, parsed.data.threadId).then(() => ({ left: true })),
          )
        },
        meeting_transcript_read: async (args) => {
          const parsed = leave.safeParse(args)

          if (!parsed.success) return toolError(parsed.error.message)

          return answer(
            'meeting_transcript_read',
            readMeetingTranscript(toolCtx, parsed.data.threadId).then(withMeetingTranscriptNote),
          )
        },
      }),
    },
    joinsPaused ? [] : ['meeting_join'],
  )
}

/** Async resolver that also enables meeting tools when the workspace configured Recall.ai BYOK. */
export async function resolveMeetingToolModule(
  ctx: Pick<PreviewToolContext, 'teamId'>,
): Promise<PreviewToolModule> {
  const globalMod = meetingToolModule(ctx)

  if (globalMod.definitions.length > 0) return globalMod
  if (await hasTeamRecallByok(ctx.teamId)) return meetingToolModule(ctx, { forceEnable: true })

  return globalMod
}

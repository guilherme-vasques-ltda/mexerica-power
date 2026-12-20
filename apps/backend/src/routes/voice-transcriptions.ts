// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { Hono } from 'hono'

import { config } from '@/config'
import { teamVcpuLimit } from '@/lib/agent/devices/box-instabox-limit'
import { AppError } from '@/lib/errors'
import { BRAND_NAME } from '@/mexerica/brand'
import { transcribeTeamRecording } from '@/mexerica/voice/transcription'
import {
  TRANSCRIPTION_MAX_AUDIO_BYTES,
  transcriptionBodyLimit,
} from '@/mexerica/voice/transcription-upload'

import type { TeamAuthVariables } from '@/middleware/auth'

/**
 * Standard dictation: the recording is transcribed with the deployment's key.
 * It is part of a subscription, so a team without one is refused.
 * A deployment with no billing service has no plans
 * and lets every team use it.
 */
export const voiceTranscriptionsRoutes = new Hono<{ Variables: TeamAuthVariables }>()

voiceTranscriptionsRoutes.post('/', transcriptionBodyLimit, async (c) => {
  const apiKey = config.voice.openaiApiKey

  if (!apiKey) {
    throw new AppError(503, 'voice_unavailable', 'Voice input is not available on this server.')
  }
  if (config.box.billingUrl && !(await teamVcpuLimit(c.get('teamId'))).own) {
    throw new AppError(
      402,
      'subscription_required',
      `Voice input is included with a ${BRAND_NAME} subscription.`,
    )
  }

  const body = await c.req.parseBody()

  if (!(body.file instanceof File)) throw new AppError(400, 'invalid_input', 'file is required')
  if (body.file.size > TRANSCRIPTION_MAX_AUDIO_BYTES) {
    throw new AppError(413, 'recording_too_large', 'The recording is too long to transcribe.')
  }
  const prompt = typeof body.prompt === 'string' && body.prompt.trim() ? body.prompt : undefined

  return c.json(
    await transcribeTeamRecording(
      config.voice.openaiBaseUrl,
      apiKey,
      body.file,
      prompt,
      c.req.raw.signal,
    ),
  )
})

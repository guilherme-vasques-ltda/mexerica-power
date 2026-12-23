// The summary, decisions and next steps of one recording. Nothing is stored here.
import { AppError } from '@/lib/errors'
import { redactSecrets } from '@/lib/secrets/scan'

import {
  MAX_SUMMARY_TRANSCRIPT,
  MEETING_SUMMARY_SYSTEM,
  meetingSummaryPrompt,
  readMeetingSummary,
  SUMMARY_MAX_TOKENS,
} from '../../../../../packages/personal-areas/src/meeting-summary.ts'
import { completeViaMexericaAi } from '../berga/autopilot-gateway'
import { toollessAnswer, toollessDeps } from '../toolless-answer'

import type { MeetingSummary } from '../../../../../packages/personal-areas/src/meeting-summary.ts'
import type { Scope } from '../berga/proposal-store'
import type { ToollessDeps } from '../toolless-answer'

/** Below the 100 s a proxy in front of the server waits for an answer. */
export const SUMMARY_BUDGET_MS = 85_000

type Reason = { status: 409 | 502 | 504; code: string; message: string }

const NO_MODEL: Reason = {
  status: 409,
  code: 'meeting_summary_no_model',
  message: 'No connected AI can summarize recordings.',
}
/** What the person can do something about; anything else is a plain failure. */
const REASONS: Record<string, Reason> = {
  berga_runtime_unsupported: NO_MODEL,
  berga_runtime_required: NO_MODEL,
  berga_runtime_offline: {
    status: 409,
    code: 'meeting_summary_offline',
    message: 'The computer that runs your AI is offline.',
  },
  berga_runtime_login_required: {
    status: 409,
    code: 'meeting_summary_sign_in',
    message: 'Sign in to your AI again.',
  },
  berga_autopilot_timeout: {
    status: 504,
    code: 'meeting_summary_timeout',
    message: 'The summary took too long.',
  },
}
const FAILED: Reason = {
  status: 502,
  code: 'meeting_summary_failed',
  message: 'The summary could not be made.',
}

const live: ToollessDeps = {
  ...toollessDeps,
  completeViaGateway: (scope, system, prompt, signal) =>
    completeViaMexericaAi(scope, system, prompt, signal, {
      strict: true,
      maxTokens: SUMMARY_MAX_TOKENS,
    }),
}

export async function summarizeMeeting(
  scope: Scope,
  { transcript, locale }: { transcript: string; locale: string },
  overrides: Partial<ToollessDeps> = {},
): Promise<MeetingSummary> {
  const deps = { ...live, ...overrides }
  // A key read aloud stays out of the question, and the quotes are held against what was sent.
  const words = (await redactSecrets(transcript)).redacted.slice(0, MAX_SUMMARY_TRANSCRIPT)
  const deadlineAt = deps.now().getTime() + SUMMARY_BUDGET_MS

  try {
    return await toollessAnswer(
      deps,
      scope,
      {
        system: MEETING_SUMMARY_SYSTEM,
        prompt: meetingSummaryPrompt(words, locale),
        parse: (reply) => readMeetingSummary(reply, words),
      },
      () => deadlineAt - deps.now().getTime(),
    )
  } catch (error) {
    const { status, code, message } =
      (error instanceof AppError ? REASONS[error.code] : undefined) ?? FAILED

    // Without the cause: a model's error may quote the meeting, and this one is logged.
    throw new AppError(status, code, message)
  }
}

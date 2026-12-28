import { z } from 'zod'

import {
  parseElicitationFormSchema,
  parseElicitationMessage,
} from '../mcp-extras/elicitation-schema'
import { defaultElicitationStore, ELICITATION_TTL_MS } from '../mcp-extras/elicitation-store'
import { pauseConversationTurnTimeout } from '../mcp-extras/turn-timeout-pause'

import { GoogleCalendarError } from './google-http'

import type { ElicitationStore } from '../mcp-extras/elicitation-store'
import type { ElicitationDecision, SanitizedStringField } from '../mcp-extras/types'

export type AgentCalendarConfirmation = {
  teamId: string
  sessionId: string
  userId: string
  locale: string
  signal?: AbortSignal
  reauthorize: () => Promise<string>
  store?: Pick<ElicitationStore, 'create' | 'waitForDecision' | 'cancel'>
  pauseTurn?: typeof pauseConversationTurnTimeout
}

const CHOICE = 'approval_choice'
const ALLOW = 'ALLOW_ONCE'
const DENY = 'DENY_ONCE'

const challenge = z.object({
  resultType: z.literal('input_required'),
  requestState: z.string().min(1),
  inputRequests: z
    .object({
      [CHOICE]: z.object({
        method: z.literal('elicitation/create'),
        params: z.object({
          mode: z.literal('form'),
          message: z.string(),
          requestedSchema: z.unknown().optional(),
        }),
      }),
    })
    .strict(),
})

export const confirmationRequired = () => new GoogleCalendarError(403, 'mcp_confirmation_required')

function approvalField(requestedSchema: unknown): SanitizedStringField {
  const parsed = parseElicitationFormSchema(requestedSchema)

  if (!parsed.ok || parsed.schema.fields.length !== 1) throw confirmationRequired()
  const field = parsed.schema.fields[0]

  if (field?.key !== CHOICE || field.type !== 'string' || !field.required || field.label === CHOICE)
    throw confirmationRequired()

  const options = (field.options ?? []).filter(({ value }) => value === ALLOW || value === DENY)

  if (
    options.length !== 2 ||
    options[0]?.value === options[1]?.value ||
    options.some(({ label, value }) => label === value)
  )
    throw confirmationRequired()

  return {
    key: CHOICE,
    type: 'string',
    label: field.label,
    description: field.description,
    required: true,
    options,
  }
}

function approvalForm(result: unknown, originalToken: string) {
  const parsed = challenge.safeParse(result)

  if (!parsed.success) throw confirmationRequired()
  const { requestState, inputRequests } = parsed.data
  const { message: rawMessage, requestedSchema } = inputRequests[CHOICE].params
  const message = parseElicitationMessage(rawMessage)
  const field = approvalField(requestedSchema)
  const visible = [
    rawMessage,
    field.label,
    field.description,
    ...(field.options ?? []).map(({ label }) => label),
  ]

  if (
    !message ||
    visible.some((value) => value.includes(requestState) || value.includes(originalToken))
  ) {
    throw confirmationRequired()
  }

  return { requestState, message, field }
}

function explicitlyApproved(decision: ElicitationDecision): boolean {
  return (
    decision.action === 'accept' &&
    !decision.completedByServer &&
    Boolean(
      decision.content &&
      Object.keys(decision.content).length === 1 &&
      decision.content[CHOICE] === ALLOW,
    )
  )
}

export async function confirmGoogleCalendarRead(
  result: unknown,
  context: AgentCalendarConfirmation | undefined,
  originalToken: string,
) {
  if (!context || context.signal?.aborted) throw confirmationRequired()
  const { requestState, message, field } = approvalForm(result, originalToken)
  const { teamId, sessionId, userId } = context
  const store = context.store ?? defaultElicitationStore
  const pause = context.pauseTurn ?? pauseConversationTurnTimeout
  const deadline = AbortSignal.timeout(ELICITATION_TTL_MS)
  const signal = context.signal ? AbortSignal.any([deadline, context.signal]) : deadline
  const card = await store.create({
    teamId,
    sessionId,
    actorUserId: userId,
    conversationOwnerUserId: userId,
    serverId: 'google-calendar',
    serverName: 'Google Calendar',
    mode: 'form',
    message,
    fields: [field],
    ttlMs: ELICITATION_TTL_MS,
  })
  const scope = { teamId, sessionId, id: card._id }
  let release: (() => void) | undefined

  try {
    signal.throwIfAborted()
    release = pause({
      teamId,
      sessionId,
      userId,
      conversationOwnerUserId: userId,
      elicitationId: card._id,
    })
    const decision = await store.waitForDecision({ ...scope, signal })

    if (!explicitlyApproved(decision)) throw confirmationRequired()
  } finally {
    release?.()
    await store.cancel(scope).catch(() => {})
  }
  signal.throwIfAborted()
  const accessToken = await context.reauthorize()

  signal.throwIfAborted()

  return {
    accessToken,
    requestState,
    inputResponses: { [CHOICE]: { action: 'accept' as const, content: { [CHOICE]: ALLOW } } },
  }
}

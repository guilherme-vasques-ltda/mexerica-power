// A server that restarts leaves the runtime's open request behind, and the runtime asks the next
// server again about the same call. That server carries on the card the person already sees.
import { isDeepStrictEqual } from 'node:util'

import { agentConversations } from '@/lib/agent/db/shared'
import { storePreviewRoute } from '@/lib/claude-code-preview/decision-routes'
import { awaitedHere } from '@/lib/claude-code-preview/decision-wait-loop'
import {
  SHOWN_INPUT_CHARS,
  expirePreviewWait,
  readPreviewRequest,
} from '@/lib/claude-code-preview/decision-waiter'

import { dropUnheardYes, ranAs } from './claimed-yes'
import { finishApprovalWait, markApprovalRuntimeReleased } from './store'

import type { PreviewDecision, PreviewWait } from '@/lib/claude-code-preview/decision-waiter'

export type AskedAgain = Pick<
  PreviewWait,
  'userId' | 'sessionId' | 'ref' | 'toolCall' | 'approvalCard' | 'nativeCuaSummary'
>

const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value ?? null))

/** Whether the call reached the card cut (`previewToolCall`): nobody may allow what they cannot read whole. */
export const isCutInput = (input: unknown) =>
  typeof input === 'string' && input.length > SHOWN_INPUT_CHARS

/**
 * An answer to the card is an answer to this call only when the card shows all of it: some
 * providers reuse a call's id. What was cut to fit the card cannot be compared.
 */
export function showsSameCall(wait: PreviewWait, asked: AskedAgain): boolean {
  const { automation: _automation, ...call } = asked.toolCall ?? { title: '' }
  const shown = plain(wait.toolCall) as Record<string, unknown> | null
  const { input } = call

  // Without what it was given, two calls look the same; `{}` also stands for a call nobody could tell.
  if (!shown || isDeepStrictEqual(plain(input ?? {}), {})) return false
  if (isCutInput(input)) return false

  return (
    isDeepStrictEqual(plain(wait.approvalCard), plain(asked.approvalCard)) &&
    isDeepStrictEqual(plain(wait.nativeCuaSummary), plain(asked.nativeCuaSummary)) &&
    Object.entries(plain(call) as Record<string, unknown>).every(([key, value]) =>
      isDeepStrictEqual(shown[key], value),
    )
  )
}

const stillAnswers = (wait: PreviewWait, decision: PreviewDecision | null) =>
  decision ? !decision.timedOut : Date.now() < (wait.deadlineAt ?? 0)

/**
 * The open wait of a call asked again after a handoff, with any answer it already has. The others
 * of that call are closed: the runtime counts a turn as working while one of them is open.
 */
export async function resumedApprovalWait(asked: AskedAgain): Promise<PreviewWait | null> {
  const { sessionId, userId, ref } = asked
  const row = await agentConversations().findOne(
    { sessionId },
    { projection: { approvalCards: 1 } },
  )
  const cards = (row?.approvalCards ?? []).filter(
    (card) => ranAs(card) === ref && card.actorUserId === userId && !card.runtimeReleased,
  )
  let kept: PreviewWait | null = null

  for (const { waitId, status } of cards.toReversed()) {
    const address = { sessionId, userId, waitId }
    const { wait, decision } = await readPreviewRequest(address)

    if (awaitedHere.has(waitId)) continue
    if (
      wait &&
      !kept &&
      status === 'waiting' &&
      stillAnswers(wait, decision) &&
      showsSameCall(wait, asked)
    ) {
      awaitedHere.add(waitId)
      kept = wait
      continue
    }
    const unheard = await dropUnheardYes(address)

    await finishApprovalWait(address, 'finished')
    if (wait) await expirePreviewWait(address)
    if (!unheard) await markApprovalRuntimeReleased(address)
  }
  if (kept) await storePreviewRoute(kept)

  return kept
}

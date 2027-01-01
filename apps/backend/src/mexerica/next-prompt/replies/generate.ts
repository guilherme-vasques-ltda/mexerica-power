import { isRuntimeAuthRequired } from '@/lib/claude-code-preview/acp-refusal-notice'
import { AppError } from '@/lib/errors'

import { usableReplies } from './filter'
import { eligible, resolveModel } from './models'
import { samePick } from './preferences'
import { contextFor, conversation, DECISION_PROMPT, replyInstructions, replyPrompt } from './prompt'

import type { ReplyPick, ReplyPreferences } from './preferences'
import type { ReplyLine } from './prompt'
import type { ReplySuggestionDeps } from './service'

type Generation = {
  userId: string
  teamId: string
  sessionId: string
  channelId: string
  origin: ReplyPick
  preferences: ReplyPreferences
  lines: ReplyLine[]
  current: () => Promise<boolean>
}

function technical(error: unknown) {
  if (!(error instanceof Error) || error.name === 'AbortError' || isRuntimeAuthRequired(error))
    return false
  if (error instanceof AppError)
    return (
      error.status >= 500 ||
      error.code === 'runtime_offline' ||
      error.code === 'runtime_not_installed'
    )

  return true
}

/** One optional check, one writer, at most one recovery on the exact connection that replied. */
export async function generateReplies(input: Generation, deps: ReplySuggestionDeps) {
  const { userId, teamId, sessionId, channelId, origin, preferences, current } = input
  const { decision, selection } = preferences
  const context = contextFor(input.lines)
  const list = async () =>
    (await deps.runtimes(teamId, userId)).filter((item) => eligible(item, userId))
  const instances = await list()
  const alternate = selection && !samePick(selection, origin) ? selection : null
  const first = alternate && resolveModel(instances, alternate) ? alternate : origin

  if (!resolveModel(instances, first) || !(await deps.left(userId))) return
  let sent = false
  const ask = async (pick: ReplyPick, check: boolean, system: string) => {
    const target = resolveModel(await list(), pick, check)

    if (!target || (check && resolveModel(instances, pick, true)?.native !== target.native))
      return { unavailable: true }
    const { instance, model, native } = target
    const timeoutMs = check ? 4500 : samePick(pick, origin) ? 10000 : 6500
    const signal = AbortSignal.timeout(timeoutMs)
    const endpoint = await deps.endpoint(teamId, instance.id, userId, 'transport')
    const answer = await deps.answer({
      provider: instance.provider,
      endpoint,
      model,
      scope: { teamId, sessionId },
      about: channelId,
      ...(native && { nativeDecision: true }),
      system,
      text: check ? conversation(context) : replyPrompt(context),
      maxChars: check ? 64 : 2000,
      timeoutMs,
      signal,
      ready: async () => {
        if (signal.aborted || !(await current())) return false
        const next = resolveModel(await list(), pick, check)

        if (!next || next.native !== native || signal.aborted || !(await deps.reserve(userId)))
          return false
        sent = true

        return !signal.aborted
      },
    })

    if (
      signal.aborted &&
      signal.reason instanceof DOMException &&
      signal.reason.name === 'TimeoutError'
    )
      return { unavailable: true }

    return { answer }
  }

  if (decision && decision.mode !== 'off') {
    const pick = decision.mode === 'chat' ? origin : decision
    const native = resolveModel(instances, pick, true)?.native
    const verdict = await ask(
      pick,
      true,
      native ? DECISION_PROMPT : DECISION_PROMPT + ' Return only the JSON literal true or false.',
    )

    if (!sent || verdict.answer !== 'true' || !(await current()) || !(await deps.left(userId)))
      return []
  }

  const style = preferences.personalize
    ? await deps.style(userId, teamId, channelId).catch(() => '')
    : ''
  const instructions = replyInstructions(preferences.prompt, style)
  let writer = first
  const attempt = await ask(writer, false, instructions).catch((error: unknown) => {
    if (writer === origin || !technical(error)) throw error

    return { unavailable: true, answer: undefined }
  })
  let answer = attempt.answer

  if (attempt.unavailable && writer !== origin) {
    if (!(await current()) || !(await deps.left(userId))) return []
    writer = origin
    answer = (await ask(writer, false, instructions)).answer
  }
  if (!sent) return
  const replies = usableReplies(
    answer,
    context.map(({ text }) => text),
  )

  return replies.length && (await current()) && resolveModel(await list(), writer) ? replies : []
}

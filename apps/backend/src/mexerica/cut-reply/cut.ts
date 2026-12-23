// MEP-1781: a reply the model stopped writing because it hit its length limit. Agents say it in
// their own ways, seen with the versions in our image: Claude Code continues by itself three times
// and then fails the turn, Codex writes a line in the answer and reports a normal end, and others
// use ACP's own `max_tokens`. All of them become `max_tokens` here; an agent that says nothing
// (OpenCode) gets no notice, since a false one is worse than none.
import { claudeNotice } from '@/lib/claude-code-preview/acp-refusal-notice'
import { turnInterruptedPart } from '@/lib/claude-code-preview/preview-transcript'
import { REPLY_CUT_CODE } from '@/lib/push/turn-outcome'
import { pushTemplate, savedLanguage } from '@/mexerica/push-copy'
import { endedWell, stopReasonOf } from '@/mexerica/trigger-good-run'

import type { UIMessage } from 'ai'

export const CUT_STOP_REASON = 'max_tokens'

const CLAUDE_CUT = /API Error: Claude['’]s response exceeded the \d+ output token maximum\b[^\n]*$/u
const CODEX_CUT = /Incomplete response returned, reason: max_output_tokens$/u

/** Claude Code's failure for a reply still cut after its own three continuations. */
export const isClaudeCut = (error: unknown) => CLAUDE_CUT.test(claudeNotice(error) ?? '')

/** The last chunk Codex's adapter writes, whole, for a reply its provider cut. */
export const isCodexCut = (lastTextChunk: string) => lastTextChunk.trim().search(CODEX_CUT) === 0

/**
 * Whether a turn a restart handed on was cut. Its outcome is the runtime's own, so Claude's is
 * still a failure and Codex's a normal end; the line each wrote at the end of the answer tells.
 */
export function handedOnCut(parts: UIMessage['parts'], outcome: unknown): boolean {
  if (stopReasonOf(outcome) === CUT_STOP_REASON) return true
  const last = parts.findLast((part) => part.type === 'text')?.text.trimEnd() ?? ''

  return endedWell(outcome)
    ? isCodexCut(last.slice(last.lastIndexOf('\n') + 1))
    : CLAUDE_CUT.test(last)
}

/** The answer without the agent's own English line about the cut, which the notice replaces. */
export function withoutCutLine(parts: UIMessage['parts']): UIMessage['parts'] {
  const index = parts.findLastIndex((part) => part.type === 'text')
  const last = parts[index]

  if (last?.type !== 'text') return parts
  const whole = last.text.trimEnd()
  const text = whole.replace(CLAUDE_CUT, '').replace(CODEX_CUT, '').trimEnd()

  if (text === whole) return parts

  return text ? parts.with(index, { ...last, text }) : parts.toSpliced(index, 1)
}

/**
 * The line under a cut reply, with the message Continue sends as the person. An app that does not
 * know the code shows the line alone.
 */
export async function cutReplyNotice(streamId: string, actorUserId: string, locale: string) {
  const language = (await savedLanguage(actorUserId).catch(() => null)) ?? locale

  return {
    ...turnInterruptedPart(`${streamId}:reply-cut`, {
      reason: 'error',
      message: pushTemplate(language, 'replyCutNotice'),
    }),
    code: REPLY_CUT_CODE,
    continueWith: pushTemplate(language, 'replyCutContinue'),
  }
}

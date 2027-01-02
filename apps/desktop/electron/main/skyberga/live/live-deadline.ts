// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { ToolCall, ToolRefusal, ToolReply } from './live-transport.ts'

/** A duplex model may claim a result it never got after about 15 to 20 s without an answer. */
export const DUPLEX_TOOL_DEADLINE_MS = 15_000

export type ToolAnswer = {
  ok: boolean
  status: 'done' | 'failed' | 'timed_out' | 'cancelled'
  reason?: ToolRefusal | 'read_note'
}

/**
 * Answers a tool call for a provider that cannot cancel one. The answer always comes, by the
 * deadline at the latest, and says what really happened: a result from before an interruption
 * or a stop is reported as cancelled, never as done, and a late result is dropped.
 */
export function guardedTool(
  run: (call: ToolCall) => Promise<ToolReply>,
  epoch: () => number,
  deadlineMs = DUPLEX_TOOL_DEADLINE_MS,
) {
  return (call: ToolCall): Promise<ToolAnswer> => {
    const asked = epoch()
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<ToolAnswer>((resolve) => {
      timer = setTimeout(() => resolve({ ok: false, status: 'timed_out' }), deadlineMs)
      timer.unref?.()
    })
    const done = run(call).then(
      (outcome): ToolAnswer =>
        epoch() !== asked
          ? { ok: false, status: 'cancelled' }
          : outcome.ok
            ? { ok: true, status: 'done' }
            : { ok: false, status: 'failed', reason: outcome.reason },
      (): ToolAnswer => ({ ok: false, status: 'failed' }),
    )

    return Promise.race([done, late]).finally(() => clearTimeout(timer))
  }
}

export const duplexInstructions =
  'You hear and see the user live. Answer in the language the user speaks. ' +
  'You may only look at the screen and point at controls; you never click or type. ' +
  'After calling a function, wait for its function_result before saying anything about the ' +
  'outcome. Never say something was found, shown or checked until the result says ok: true. ' +
  'If the status is timed_out, cancelled or failed, say plainly that it did not happen.'

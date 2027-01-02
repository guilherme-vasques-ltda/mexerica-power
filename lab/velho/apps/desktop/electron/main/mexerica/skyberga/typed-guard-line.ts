// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { TYPED_LINE_CAP } from './typed-guard-rules.ts'

/** `unread`: the line may hold text that was never seen here, such as a paste or a history entry. */
export type ScopeState = { buffer: string; overflow: boolean; unread?: boolean }
export const EMPTY: ScopeState = { buffer: '', overflow: false }

export function applyChunk(state: ScopeState, chunk: string, rejectOverflow = false): ScopeState {
  let { buffer, overflow, unread } = state

  if (rejectOverflow && overflow) return state
  for (const ch of chunk) {
    if (ch === '\b' || ch === '\u007f') buffer = buffer.slice(0, -1)
    else if ((ch === '\n' || ch === '\r') && !buffer.endsWith('\\')) {
      buffer = ''
      overflow = false
      unread = false
    } else {
      buffer += ch
      if (buffer.length > TYPED_LINE_CAP) {
        if (rejectOverflow) return { buffer: state.buffer, overflow: true }
        overflow = true
        buffer = buffer.slice(-TYPED_LINE_CAP)
      }
    }
  }

  return { buffer, overflow, ...(unread ? { unread } : {}) }
}

export const isIdle = (state: ScopeState) => state.buffer === '' && !state.overflow && !state.unread

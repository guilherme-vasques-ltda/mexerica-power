// Original clean-room implementation for Mexerica (MEP-1572).
// Pure and free of DOM and Electron imports: the main process and the renderer both parse the
// target with this one function, because neither side may trust what the other one sent.

export type NotificationTarget =
  | { kind: 'mention'; messageId: string }
  | { kind: 'approval'; toolCallId: string; messageId?: string }
  | { kind: 'question'; toolCallId: string; messageId?: string }
  | { kind: 'reply'; messageId: string }
  | { kind: 'failure'; messageId?: string; toolCallId?: string }

const MAX_ID_LENGTH = 200
const ID_PATTERN = /^[A-Za-z0-9_:.-]+$/

function idOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.length <= MAX_ID_LENGTH && ID_PATTERN.test(value)
    ? value
    : undefined
}

function hasOnly(raw: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(raw).every((key) => allowed.includes(key))
}

/** The id that is present: undefined when absent, null when present but not an acceptable id. */
function optionalId(value: unknown): string | undefined | null {
  if (value === undefined) return undefined

  return idOf(value) ?? null
}

/**
 * The target a notification carries, or undefined when it is not one this app wrote: an unknown
 * kind, a missing, oversized or odd id, or fields it does not have. A click that
 * carries something else is refused; only one that carries nothing is a plain open.
 */
export function parseNotificationTarget(raw: unknown): NotificationTarget | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined
  const value = raw as Record<string, unknown>
  const messageId = optionalId(value.messageId)
  const toolCallId = optionalId(value.toolCallId)

  if (messageId === null || toolCallId === null) return undefined
  switch (value.kind) {
    case 'mention':
    case 'reply':
      if (!hasOnly(value, ['kind', 'messageId']) || !messageId) return undefined

      return { kind: value.kind, messageId }
    case 'approval':
    case 'question':
      if (!hasOnly(value, ['kind', 'toolCallId', 'messageId']) || !toolCallId) return undefined

      return { kind: value.kind, toolCallId, ...(messageId ? { messageId } : {}) }
    case 'failure':
      if (!hasOnly(value, ['kind', 'messageId', 'toolCallId'])) return undefined

      return {
        kind: 'failure',
        ...(messageId ? { messageId } : {}),
        ...(toolCallId ? { toolCallId } : {}),
      }
    default:
      return undefined
  }
}

/** The order a click was made in, counted by the main process: a positive whole number, else undefined. */
export function parseClickSeq(raw: unknown): number | undefined {
  return typeof raw === 'number' && Number.isSafeInteger(raw) && raw > 0 ? raw : undefined
}

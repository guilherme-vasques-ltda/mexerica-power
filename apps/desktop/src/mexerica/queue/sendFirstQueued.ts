// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

/** Fields of a queued message needed to decide if Cmd/Ctrl+Enter can send it now. */
export type SteerableCandidate = {
  id: string
  steering?: boolean
  failed?: string
  pendingComputerWait?: boolean
  cancellingComputerWait?: boolean
  computerWait?: { sending?: boolean }
}

/** First waiting message safe to steer right now, or undefined when none qualifies. */
export function firstSteerableQueuedId(
  items: readonly SteerableCandidate[],
  canSteer: boolean,
  isHeldInFull: (id: string) => boolean,
): string | undefined {
  if (!canSteer) return undefined

  return items.find(
    (item) =>
      !item.steering &&
      !item.failed &&
      !item.pendingComputerWait &&
      !item.cancellingComputerWait &&
      !item.computerWait &&
      isHeldInFull(item.id),
  )?.id
}

export type SteerShortcutEvent = {
  key: string
  metaKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
  preventDefault?: () => void
}

/** Matches decisionKeys.ts: Cmd on macOS (without Ctrl), Ctrl elsewhere (without Cmd). */
export function isSteerFirstQueuedShortcut(
  event: SteerShortcutEvent,
  context: {
    isMac: boolean
    isEmpty: boolean
    hasFiles: boolean
    readOnly: boolean
    composing: boolean
  },
): boolean {
  const modPressed = context.isMac
    ? event.metaKey && !event.ctrlKey
    : event.ctrlKey && !event.metaKey

  return (
    modPressed &&
    event.key === 'Enter' &&
    !event.shiftKey &&
    !event.altKey &&
    context.isEmpty &&
    !context.hasFiles &&
    !context.readOnly &&
    !context.composing
  )
}

/** Triggers sending the first eligible queued message when the shortcut matches. */
export function trySendFirstQueued(
  event: SteerShortcutEvent,
  context: {
    isMac: boolean
    isEmpty: boolean
    hasFiles: boolean
    readOnly: boolean
    composing: boolean
  },
  onSendFirstQueued?: () => void,
): boolean {
  if (!onSendFirstQueued || !isSteerFirstQueuedShortcut(event, context)) return false
  event.preventDefault?.()
  onSendFirstQueued()

  return true
}

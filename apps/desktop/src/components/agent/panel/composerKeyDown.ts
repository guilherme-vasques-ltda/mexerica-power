// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isMac } from '../../../lib/platform'
import { trySendFirstQueued } from '../../../mexerica/queue/sendFirstQueued'

import type { ComposerState } from './useComposerState'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'

/** Handles composer Tab suggestion completion, quick-send shortcuts, Mod+Enter queue steer, and plain Enter send. */
export function handleComposerKeyDown(
  e: ReactKeyboardEvent<HTMLDivElement>,
  state: ComposerState,
  opts: {
    readOnly: boolean
    recallsOnKeyDown: (e: ReactKeyboardEvent<HTMLDivElement>) => boolean
    insertText: (text: string, opts?: { appendToEnd?: boolean }) => void
    submit: () => void
    onQuickSendKeyDown?: (e: ReactKeyboardEvent<HTMLDivElement>) => boolean
    onSendFirstQueued?: () => void
    onNextPrompt?: (insert: boolean) => boolean
  },
): void {
  const native = e.nativeEvent as globalThis.KeyboardEvent & { keyCode?: number }
  const composing = state.composingRef.current || native.isComposing || native.keyCode === 229

  // Tab drops the whole suggestion in. It is an example prompt rather than a
  // prefix of what you were typing, so there is nothing to complete word by
  // word — and only while the box is still empty, or Tab would stop being the
  // key that leaves the composer.
  const plain = !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat

  if (!e.defaultPrevented && !composing && plain && state.canCompleteSuggestion) {
    const insert = e.key === 'Tab'
    const dismiss = e.key === 'Escape'

    if (state.nextPrompt && (insert || dismiss) && opts.onNextPrompt?.(insert)) {
      e.preventDefault()
      if (dismiss) e.stopPropagation()

      return
    }
    if (!state.nextPrompt && insert && state.readText() === '') {
      e.preventDefault()
      opts.insertText(state.suggestedPrompt, { appendToEnd: true })

      return
    }
  }
  if (e.key === 'Escape' && e.repeat && !composing) {
    e.stopPropagation()

    return
  }
  if (opts.recallsOnKeyDown(e)) return
  if (opts.onQuickSendKeyDown?.(e)) return

  if (
    trySendFirstQueued(
      e,
      {
        isMac,
        isEmpty: state.isEmpty,
        hasFiles: state.filePaths.length > 0,
        readOnly: opts.readOnly,
        composing,
      },
      opts.onSendFirstQueued,
    )
  )
    return
  if (e.key === 'Enter' && !e.shiftKey && !opts.readOnly && !composing) {
    // Enter keeps the default send behavior; the send menu offers queueing.
    e.preventDefault()
    opts.submit()
  }
}

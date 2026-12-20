// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isMac } from '../../../lib/platform.ts'
import {
  isComposerSendKey,
  isComposingKey,
  keyboardSendMode,
} from '../../../mexerica/composer-send/mode.ts'
import { readComposerSendKeyMode } from '../../../mexerica/composer-send/preference.ts'
import { trySendFirstQueued } from '../../../mexerica/queue/sendFirstQueued.ts'

import type { ComposerState } from './useComposerState'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'

export function handleComposerKeyDown(
  e: ReactKeyboardEvent<HTMLDivElement>,
  state: ComposerState,
  opts: {
    readOnly: boolean
    sendBlocked?: boolean
    recallsOnKeyDown: (e: ReactKeyboardEvent<HTMLDivElement>) => boolean
    insertText: (text: string, opts?: { appendToEnd?: boolean }) => void
    submit: (mode?: 'queue') => void
    onQuickSendKeyDown?: (e: ReactKeyboardEvent<HTMLDivElement>, queueOnly: boolean) => boolean
    onSendFirstQueued?: () => void
    onNextPrompt?: (insert: boolean) => boolean
  },
): void {
  if (e.defaultPrevented || isComposingKey(e.nativeEvent, state.composingRef.current)) return

  // Tab drops the whole suggestion in. It is an example prompt rather than a
  // prefix of what you were typing, so there is nothing to complete word by
  // word — and only while the box is still empty, or Tab would stop being the
  // key that leaves the composer.
  const plain = !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat

  if (plain && state.canCompleteSuggestion) {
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
  if (e.key === 'Escape' && e.repeat) {
    e.stopPropagation()

    return
  }
  if (opts.recallsOnKeyDown(e)) return
  if (e.key !== 'Enter') return
  const mode = readComposerSendKeyMode()
  const sendKey = isComposerSendKey(e, mode, isMac)
  const sendMode = keyboardSendMode(mode)

  if (e.repeat) {
    if (sendKey) e.preventDefault()

    return
  }
  if (opts.onQuickSendKeyDown?.(e, sendMode === 'queue')) return

  if (
    !sendMode &&
    !opts.sendBlocked &&
    trySendFirstQueued(
      e,
      {
        isMac,
        isEmpty: state.isEmpty,
        hasFiles: state.filePaths.length > 0,
        readOnly: opts.readOnly,
        composing: false,
      },
      opts.onSendFirstQueued,
    )
  )
    return
  if (sendKey && !opts.readOnly) {
    e.preventDefault()
    if (!opts.sendBlocked) opts.submit(sendMode)
  }
}

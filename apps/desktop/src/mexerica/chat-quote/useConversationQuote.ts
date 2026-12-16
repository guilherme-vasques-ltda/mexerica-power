// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useState } from 'react'

import { t } from '../../i18n/index.ts'

import type { AgentMessageMention, AgentMessageReply } from '../../api/mention-types.ts'
import type { ComposerSendMode } from '../../components/agent/panel/composerMentionChips.ts'
import type { QuoteSelectionTarget } from './contract.ts'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'

type QuoteBySession = Record<string, AgentMessageReply | undefined>

/**
 * Manages per-session quote state for Task/Bot conversations, handles focus +
 * Escape dismissal, and restores the quote if a send is refused or fails.
 */
export function useConversationQuote({
  sessionId,
  readOnly,
  composerEl,
  onSend,
}: {
  sessionId: string
  readOnly: boolean
  composerEl: HTMLElement | null
  onSend: (
    text: string,
    filePaths: string[],
    mentions?: AgentMessageMention[],
    mode?: ComposerSendMode,
    completeWait?: (accepted: boolean) => void,
    replyTo?: AgentMessageReply,
  ) => boolean | Promise<boolean>
}) {
  const [quotesBySession, setQuotesBySession] = useState<QuoteBySession>({})
  const activeQuote = !readOnly && sessionId ? (quotesBySession[sessionId] ?? null) : null

  const clearQuote = useCallback(
    (targetSessionId = sessionId) => {
      if (!targetSessionId) return
      setQuotesBySession((prev) => {
        if (!prev[targetSessionId]) return prev
        const next = { ...prev }

        delete next[targetSessionId]

        return next
      })
    },
    [sessionId],
  )

  const focusEditor = useCallback(() => {
    requestAnimationFrame(() => {
      composerEl?.querySelector<HTMLElement>('[contenteditable="true"]')?.focus()
    })
  }, [composerEl])

  const handleQuoteSelection = useCallback(
    (selection: QuoteSelectionTarget) => {
      if (readOnly || !sessionId) return
      const quote: AgentMessageReply = {
        id: selection.messageId,
        authorName: selection.authorName || t('Assistant'),
        text: selection.text,
      }

      setQuotesBySession((prev) => ({ ...prev, [sessionId]: quote }))
      focusEditor()
    },
    [focusEditor, readOnly, sessionId],
  )

  const handleComposerKeyDown = useCallback(
    (event: ReactKeyboardEvent) => {
      if (event.key === 'Escape' && activeQuote && !event.defaultPrevented) {
        clearQuote(sessionId)
      }
    },
    [activeQuote, clearQuote, sessionId],
  )

  const sendWithQuote = useCallback(
    (
      text: string,
      filePaths: string[],
      mentions?: AgentMessageMention[],
      options?: {
        mode?: ComposerSendMode
        completeWait?: (accepted: boolean) => void
      },
      // Preserves sync/async union from PanelCtx.sendInActive without wrapping sync sends in Promises.
      // eslint-disable-next-line sonarjs/function-return-type
    ): boolean | Promise<boolean> => {
      const targetSession = sessionId
      const quote = activeQuote ?? undefined

      if (quote && (text.trim() || filePaths.length > 0)) {
        clearQuote(targetSession)
      }

      const result = onSend(text, filePaths, mentions, options?.mode, options?.completeWait, quote)

      if (result === false) {
        if (quote && targetSession) {
          setQuotesBySession((prev) => ({ ...prev, [targetSession]: quote }))
        }

        return false
      }

      if (result === true) return true

      return result.then(
        (accepted) => {
          if (!accepted && quote && targetSession) {
            setQuotesBySession((prev) => ({ ...prev, [targetSession]: quote }))
          }

          return accepted
        },
        (error: unknown) => {
          if (quote && targetSession) {
            setQuotesBySession((prev) => ({ ...prev, [targetSession]: quote }))
          }
          throw error
        },
      )
    },
    [activeQuote, clearQuote, onSend, sessionId],
  )

  return {
    activeQuote,
    clearActiveQuote: () => clearQuote(sessionId),
    handleQuoteSelection,
    handleComposerKeyDown,
    sendWithQuote,
  }
}

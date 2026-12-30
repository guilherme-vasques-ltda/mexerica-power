import { isNetworkError } from '../../api/errors.ts'

import { readKeptChat } from './keptChats.ts'

import type { KeptMessage } from '../../../shared/mexerica/kept-chats.ts'
import type { OpeningConversation } from '../../components/agent/panel/ctx.ts'
import type { Dispatch, SetStateAction } from 'react'

const ASK_AGAIN_MS = 5_000

/** Tells the main process a chat was opened, so its last messages are kept. */
export function chatOpened(teamId: string | undefined, sessionId: string): void {
  if (!teamId || typeof window === 'undefined') return
  window.api?.mexericaChatOpened?.(teamId, sessionId)
}

/** Shows what this computer kept of a chat while it opens. */
export function showKeptMessages(
  teamId: string | undefined,
  sessionId: string,
  isOpening: () => boolean,
  setOpening: Dispatch<SetStateAction<OpeningConversation | null>>,
) {
  const kept = readKeptChat(teamId, sessionId)

  void kept.then((messages) => {
    // Nothing kept any more: what an earlier try showed goes too.
    if (isOpening())
      setOpening((cur) =>
        cur?.sessionId === sessionId && !cur.unavailable && (messages || cur.kept)
          ? { ...cur, kept: messages ?? undefined }
          : cur,
      )
  })

  return {
    /** With messages to read, no connection is no failure: the chat is asked for again, and they
     *  stay on screen meanwhile. */
    async askAgain(error: unknown, open: (messages: KeptMessage[]) => Promise<void>) {
      const messages = isNetworkError(error) && (await kept)

      if (!messages || !isOpening()) return false
      setTimeout(() => {
        if (isOpening()) void open(messages)
      }, ASK_AGAIN_MS)

      return true
    },
  }
}

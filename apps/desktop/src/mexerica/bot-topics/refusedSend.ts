// A send to a topic that could not be put on its chosen model was never stored (MEP-1539): it
// leaves the transcript and goes back to that conversation's own message box.
import { useEffect } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import type { AgentMessageMention } from '../../api/agent-types'
import type { Tab } from '../../components/agent/panel/model'
import type { SendDraft } from '../../components/agent/panel/queuedAutoSend'

type Refused = { text: string; filePaths: string[]; mentions?: AgentMessageMention[] }

// Kept by conversation until its composer is on screen, so switching tabs does not lose it.
const refused = new Map<string, Refused>()

export function refusedTopicSend(
  tab: Tab,
  draft: SendDraft | undefined,
  ev: Record<string, unknown>,
): Tab {
  const idle = {
    ...tab,
    streaming: false,
    connected: false,
    streamId: null,
    streamStartedAt: null,
    phase: null,
    autoResumeAttempts: 0,
    error: null,
  }

  toast.error(
    ev.reason === 'update'
      ? t('This bot needs an update before it can use the chosen model')
      : t('The model for this topic is not available'),
    t('Your message was not sent and is back in the message box.'),
  )
  if (!draft) return idle
  const mentions = tab.messages.find(({ id }) => id === draft.id)?.metadata?.mentions

  refused.set(tab.sessionId, {
    text: draft.text,
    filePaths: draft.filePaths,
    ...(mentions?.length && { mentions }),
  })

  return { ...idle, messages: tab.messages.filter(({ id }) => id !== draft.id) }
}

export function takeRefusedSend(sessionId: string): Refused | undefined {
  const kept = refused.get(sessionId)

  refused.delete(sessionId)

  return kept
}

export function useRefusedSend(
  sessionId: string | undefined,
  insert:
    ((text: string, filePaths?: string[], mentions?: AgentMessageMention[]) => void) | undefined,
) {
  useEffect(() => {
    if (!sessionId || !insert) return
    const kept = takeRefusedSend(sessionId)

    if (kept) insert(kept.text, kept.filePaths, kept.mentions)
  })
}

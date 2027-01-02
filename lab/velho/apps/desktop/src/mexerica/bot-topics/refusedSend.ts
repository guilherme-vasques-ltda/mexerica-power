// A send to a topic that could not be put on its chosen model, or that was stopped while the model
// was being checked, was never stored (MEP-1539): it leaves the transcript and goes back to that
// conversation's own message box.
import { useEffect } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import type { AgentMessageMention } from '../../api/agent-types'
import type { Tab } from '../../components/agent/panel/model'
import type { SendDraft } from '../../components/agent/panel/queuedAutoSend'

type Refused = { text: string; filePaths: string[]; mentions?: AgentMessageMention[] }

// Kept by conversation until its composer is on screen, so switching tabs does not lose it.
const refused = new Map<string, Refused>()

/** Why a send that was never stored did not go. */
export function refusedSendTitle(reason: unknown): string {
  if (reason === 'update') return t('This bot needs an update before it can use the chosen model')
  if (reason === 'stopped') return t('Your message was not sent')

  return t('The model for this topic is not available')
}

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

  // Another window, or the app after a restart: there is no text here to give back.
  if (!draft) {
    toast.error(refusedSendTitle(ev.reason), t('Your message was not sent'))

    return idle
  }
  toast.error(
    refusedSendTitle(ev.reason),
    t('Your message was not sent and is back in the message box.'),
  )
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

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useLayoutEffect, useRef } from 'react'

import { api } from '../../../api.ts'
import { useStableCallback } from '../../../hooks/useStableCallback.ts'
import { t } from '../../../i18n/index.ts'
import { publishRuntimeStates, runtimeStateOf } from '../../../lib/agentRuntimeStates.ts'
import { trackError } from '../../../lib/analytics.ts'
import { shouldResumeRuntimeWakeup } from '../../../lib/runtimeWakeup.ts'
import { toast } from '../../ui/toast.ts'

import {
  adoptStoredTranscript,
  probesBeforeAttach,
  scheduleReads,
  shouldDeferTranscriptCatchUp,
  singleConversationRead,
} from './conversationCatchUp.ts'
import { listsRuntimeState } from './listedRuntimeState.ts'
import { transcriptSignature } from './persistence.ts'
import { readLatestMessages, readStoredReply } from './storedReply.ts'
import { getAgentLocale } from './textUtils.ts'
import { TIMELINE_CHANGED_EVENT } from './timelineEvents.ts'
import { toUiMessages } from './toUiMessages.ts'

import type { PanelCtx } from './ctx.ts'

type Acc = Pick<
  PanelCtx,
  | 'activeTab'
  | 'currentUser'
  | 'kubeContextRef'
  | 'lastSyncedRef'
  | 'setTabs'
  | 'stoppedRunIdsRef'
  | 'tabsRef'
  | 'teamId'
  | 'urlRef'
  | 'visible'
>

export function useConversationCatchUp(acc: Acc) {
  const revisions = useRef(new Map<string, string>())
  const generation = useRef<object | null>(null)
  const refresh = useRef<(() => Promise<void>) | null>(null)
  const {
    activeTab,
    kubeContextRef,
    lastSyncedRef,
    setTabs,
    stoppedRunIdsRef,
    tabsRef,
    teamId,
    urlRef,
    visible,
  } = acc
  const userId = acc.currentUser?.id
  const tabId = activeTab?.id
  const sessionId = activeTab?.sessionId
  const streaming = activeTab?.streaming ?? false
  const canProbe = probesBeforeAttach({
    attached: activeTab?.claudeCodeRuntimeAttached,
    stored: activeTab?.stored,
    streaming,
    messageCount: activeTab?.messages.length ?? 0,
  })
  const scope = JSON.stringify([userId, teamId, tabId, sessionId])

  useLayoutEffect(() => {
    generation.current = {}
    revisions.current.clear()

    return () => {
      generation.current = null
      refresh.current = null
    }
  }, [scope, visible])

  const refreshConversation = useStableCallback(async (targetScope: string) => {
    if (!userId || !visible || scope !== targetScope || streaming) return
    await refresh.current?.()
  })

  useEffect(() => {
    if (!visible || !sessionId || !canProbe) return
    const currentGeneration = generation.current
    const readKey = JSON.stringify([userId, teamId, sessionId])
    const state = { stopped: false }
    const currentScope = () => !state.stopped && generation.current === currentGeneration
    const readTab = () =>
      currentScope()
        ? tabsRef.current.find((tab) => tab.id === tabId && tab.sessionId === sessionId)
        : undefined
    const poll = singleConversationRead(readKey, currentScope, async (manual) => {
      try {
        // Metadata probe: `activeRun` and `messageCount` do not depend on the
        // messages, so ask for none (a server that predates `messages=omit`
        // sends the one `tail` allows). The transcript tail is fetched below
        // only when the stored count has grown.
        // Reads with the runtime state are slow; the session list publishes it for what it lists.
        const probe = manual
          ? null
          : await api.agentGetConversation(sessionId, teamId, {
              tail: 1,
              messages: 'omit',
              ...(listsRuntimeState(teamId, sessionId) && { runtimeState: 'omit' as const }),
            })

        const current = readTab()

        if (!current) return
        if (probe?.runtimeState) publishRuntimeStates([[sessionId, probe.runtimeState]])
        if (probe)
          setTabs((tabs) =>
            tabs.map((tab) =>
              currentScope() && tab.id === tabId && tab.sessionId === sessionId
                ? {
                    ...tab,
                    timelineEvents: probe.timelineEvents,
                    promptSuggestion: probe.promptSuggestion,
                    nextPrompt: probe.nextPrompt,
                    waitingAnswers: probe.waitingAnswers,
                    answeredInChat: probe.answeredInChat,
                    approvalCards: probe.approvalCards,
                    canRewind: probe.canRewind,
                    canStartSelectedProject: probe.canStartSelectedProject,
                    // The backend can move the conversation to another agent (fallback, #1149).
                    ...(probe.runtimeId && {
                      agentRuntime: probe.agentRuntime,
                      runtimeId: probe.runtimeId,
                      runtimeLabel: probe.runtimeLabel,
                    }),
                  }
                : tab,
            ),
          )
        // An open response is only a transport. It cannot override runtime state.
        // A fresh retry briefly has no backend activeRun and the runtime is idle.
        // Keep rendering its live transport; a stored failed-attempt transcript
        // must not replace it. Runtime status above is still always refreshed.
        const activeRun = probe?.activeRun

        if (shouldDeferTranscriptCatchUp(current, activeRun)) return
        const stoppedStreamId = stoppedRunIdsRef.current.get(sessionId)

        if (activeRun && !shouldResumeRuntimeWakeup(activeRun, stoppedStreamId)) return
        if (probe && (!activeRun || activeRun.streamId !== stoppedStreamId)) {
          stoppedRunIdsRef.current.delete(sessionId)
        }

        if (activeRun) {
          const startedAt = activeRun.startedAt ? Date.parse(activeRun.startedAt) : Date.now()

          setTabs((tabs) =>
            tabs.map((tab) =>
              currentScope() && tab.id === tabId && tab.sessionId === sessionId
                ? {
                    ...tab,
                    streaming: true,
                    connected: false,
                    streamId: activeRun.streamId,
                    attachedStreamId: activeRun.streamId,
                    streamStartedAt: Number.isFinite(startedAt) ? startedAt : Date.now(),
                    phase: null,
                    error: null,
                  }
                : tab,
            ),
          )
          void window.api
            .agentStart({
              streamId: activeRun.streamId,
              sessionId,
              teamId,
              messages: toUiMessages(current.messages),
              baseIndex: current.historyBaseIndex,
              locale: getAgentLocale(),
              url: urlRef.current,
              kubeContext: kubeContextRef.current ?? undefined,
              resume: true,
              resumeFrom: 0,
              credentialAccess: current.credentialAccess,
            })
            .catch((error: unknown) => {
              if (!readTab()) return
              stoppedRunIdsRef.current.set(sessionId, activeRun.streamId)
              const message = error instanceof Error ? error.message : String(error)

              trackError(
                {
                  source: 'agent_stream',
                  phase: 'runtime_wakeup_resume_failed',
                  message,
                  streamId: activeRun.streamId,
                  sessionId,
                },
                error,
              )
              setTabs((tabs) =>
                tabs.map((tab) =>
                  currentScope() &&
                  tab.id === tabId &&
                  tab.sessionId === sessionId &&
                  tab.streamId === activeRun.streamId
                    ? {
                        ...tab,
                        streaming: false,
                        streamId: null,
                        streamStartedAt: null,
                        error: message,
                      }
                    : tab,
                ),
              )
            })

          return
        }
        const revision = probe?.transcriptUpdatedAt
        const result = await readStoredReply({
          current,
          readTab,
          load: (tail) =>
            manual
              ? readLatestMessages(sessionId, teamId, tail)
              : api.agentGetConversation(sessionId, teamId, { tail, runtimeState: 'omit' }),
          messageCount: probe?.messageCount ?? 0,
          contentChanged: Boolean(revision && revisions.current.get(sessionId) !== revision),
          manual,
          rewinds: probe ? probe.rewinds : current.rewinds,
        })

        if (!result || !currentScope()) return
        if (result.kind === 'no-reply') {
          if (manual) toast.info(t('No reply yet.'))

          return
        }
        const { latest, transcript } = result

        setTabs((tabs) =>
          tabs.map((tab) => {
            if (
              !currentScope() ||
              tab.id !== tabId ||
              tab.sessionId !== sessionId ||
              tab.streaming ||
              tab.error !== latest.error ||
              tab.messages !== latest.messages
            )
              return tab
            if (result.revision) revisions.current.set(sessionId, result.revision)
            const next = adoptStoredTranscript(tab, transcript)

            lastSyncedRef.current.set(sessionId, transcriptSignature(next))

            return next
          }),
        )
      } catch {
        if (manual && readTab()) toast.error(t('Could not refresh the conversation.'))
      }
    })

    refresh.current = () => poll(true)

    const running = () => {
      const now = runtimeStateOf(sessionId)

      return now?.state === 'active' || Boolean(now?.requestPending)
    }
    const stopReads = scheduleReads({ teamId: teamId ?? '', sessionId, running }, poll, readTab)
    const pollIfThisSession = (event: Event) => {
      if ((event as CustomEvent<string>).detail === sessionId) void poll()
    }

    window.addEventListener(TIMELINE_CHANGED_EVENT, pollIfThisSession)

    return () => {
      state.stopped = true
      stopReads()
      refresh.current = null
      window.removeEventListener(TIMELINE_CHANGED_EVENT, pollIfThisSession)
    }
  }, [
    sessionId,
    tabId,
    canProbe,
    streaming,
    kubeContextRef,
    lastSyncedRef,
    setTabs,
    stoppedRunIdsRef,
    tabsRef,
    teamId,
    urlRef,
    visible,
    userId,
    scope,
  ])

  return refreshConversation
}

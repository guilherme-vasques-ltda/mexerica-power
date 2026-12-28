// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useMemo } from 'react'

import { api } from '../../../api'
import { locale } from '../../../i18n'

import { runDecideAuthorization } from './authorizationDecide'

import type { PanelCtx } from './ctx'
import type { AuthorizationDecisionAction } from './parts'

type Acc = Pick<
  PanelCtx,
  | 'activeId'
  | 'activePendingAuthToolCallId'
  | 'activeTab'
  | 'credentialAccessRef'
  | 'kubeContextRef'
  | 'sendableCredentialAccess'
  | 'setTabs'
  | 'tabsRef'
  | 'teamId'
  | 'urlRef'
>

export function useAuthorizationFlows(acc: Acc) {
  const {
    activeId,
    activePendingAuthToolCallId,
    activeTab,
    credentialAccessRef,
    kubeContextRef,
    sendableCredentialAccess,
    setTabs,
    tabsRef,
    teamId,
    urlRef,
  } = acc

  const decideAuthorization = useCallback(
    (toolCallId: string, decision: AuthorizationDecisionAction) =>
      runDecideAuthorization(
        {
          tabsRef,
          activeId,
          setTabs,
          sendableCredentialAccess,
          credentialAccessRef,
          teamId,
          urlRef,
          kubeContextRef,
        },
        toolCallId,
        decision,
      ),
    [
      tabsRef,
      activeId,
      setTabs,
      sendableCredentialAccess,
      credentialAccessRef,
      teamId,
      urlRef,
      kubeContextRef,
    ],
  )

  const sessionId = activeTab?.sessionId
  const loadNativeCuaSummary = useCallback(
    async (approvalId: string) => {
      if (!sessionId) return undefined
      const response = await api.agentNativeCuaSummary(sessionId, approvalId, teamId)

      return response.summary
    },
    [sessionId, teamId],
  )
  const explain = useCallback(
    (approvalId: string) =>
      sessionId
        ? api.agentExplainToolApproval(sessionId, approvalId, teamId, locale)
        : Promise.reject(new Error('No conversation')),
    [sessionId, teamId],
  )
  const authorizationContextValue = useMemo(
    () => ({
      decide: decideAuthorization,
      loadNativeCuaSummary,
      explain,
      activeToolCallId: activePendingAuthToolCallId,
      readOnly: activeTab?.readOnly ?? false,
      teamId,
    }),
    [
      decideAuthorization,
      loadNativeCuaSummary,
      explain,
      activePendingAuthToolCallId,
      activeTab?.readOnly,
      teamId,
    ],
  )

  return { authorizationContextValue }
}

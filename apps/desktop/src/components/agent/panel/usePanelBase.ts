import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { useAgentRuntimeStates } from '../../../lib/agentRuntimeStates'

import { HOME_TAB_ID } from './model'
import { panelVisible } from './panelVisibility'
import { useNewConversationRuntime } from './useNewConversationRuntime'

import type { PanelCtx } from './ctx'
import type { Tab } from './model'

type Acc = Pick<
  PanelCtx,
  'kubeContext' | 'open' | 'runtimeKubeContextRef' | 'runtimeUrlRef' | 'teamId' | 'url'
>

export function usePanelBase(acc: Acc) {
  const { kubeContext, open, runtimeKubeContextRef, runtimeUrlRef, teamId, url } = acc

  const conversationRuntime = useNewConversationRuntime(teamId)
  const visible = panelVisible(open)
  // Read the latest URL inside callbacks without re-creating them on every nav.
  const localUrlRef = useRef<string | undefined>(url)

  useEffect(() => {
    localUrlRef.current = url
  }, [url])
  const urlRef = runtimeUrlRef ?? localUrlRef
  // Same pattern for the workspace tab's kubeconfig context — `agentStart`
  // calls live inside long-lived callbacks (resume handler, retry handler,
  // etc.) and a ref keeps them current without re-creating closures.
  const localKubeContextRef = useRef<string | null | undefined>(kubeContext)

  useEffect(() => {
    localKubeContextRef.current = kubeContext
  }, [kubeContext])
  const kubeContextRef = runtimeKubeContextRef ?? localKubeContextRef
  // Same pattern for teamId so the long-lived agent event listener can fire
  // auto-resume requests with the active team without tearing down + re-
  // registering the IPC subscription on every team switch.
  const teamIdRef = useRef<string | undefined>(teamId)

  useEffect(() => {
    teamIdRef.current = teamId
  }, [teamId])

  const [localTabs, setTabs] = useState<Tab[]>([])
  const runtimeStates = useAgentRuntimeStates()
  const [withRuntime] = useState(() => new WeakMap<Tab, Tab>())
  const tabs = useMemo(
    () =>
      localTabs.map((tab) => {
        // Tabs never hold their own copy: the shared store is the only one.
        const runtimeState = runtimeStates.get(tab.sessionId)
        const known = withRuntime.get(tab)

        if (!runtimeState) return tab
        if (known?.runtimeState === runtimeState) return known
        const next = { ...tab, runtimeState }

        withRuntime.set(tab, next)

        return next
      }),
    [localTabs, runtimeStates, withRuntime],
  )
  const [activeId, setActiveId] = useState<string>(HOME_TAB_ID)
  const tabsRef = useRef(tabs)

  useLayoutEffect(() => {
    tabsRef.current = tabs
  }, [tabs])

  return {
    ...conversationRuntime,
    visible,
    urlRef,
    kubeContextRef,
    teamIdRef,
    tabs,
    setTabs,
    activeId,
    setActiveId,
    tabsRef,
  }
}

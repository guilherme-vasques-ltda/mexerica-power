// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'
import { createContext, useCallback, useRef, useState } from 'react'

import { botOfChannel } from '../../components/channels/botChats'
import { agentSessionsQuery } from '../../components/sidebar/agentSessions'
import { dismissBotDetails, useBotDetailsOpen } from '../../lib/botDetailsPanel'
import { queryClient } from '../../lib/query/client'
import { setIncognitoPanel, useIncognitoPanel } from '../private-room/incognito-panel'

import { usePaneId } from '../../app/workspace/WorkspacePaneContext'
import { setChatSummaryOpen, useChatSummaryOpen } from '../../lib/chatSummaryPanel'

import { useBergaEnabled } from './queries'

export type CompanionView = 'chat' | 'tower'
type Companion = {
  owner: string
  location: string
  sessionId?: string
  view: CompanionView
  pinned: boolean
}

type Host = {
  teamId?: string
  userId: string
  sessionId: string | null
  page?: string
  dockOpen: boolean
  closeDock: () => void
}

/** A companion belongs to one pane, person and team. Only a pin follows navigation. */
export function useBergaCompanion(host: Host) {
  const paneId = usePaneId()
  const summary = useChatSummaryOpen(paneId)
  const enabled = useBergaEnabled(host.teamId)
  const [saved, set] = useState<Companion>()
  const focusRequested = useRef(false)
  const opener = useRef<HTMLElement | null>(null)
  const close = useCallback(() => {
    focusRequested.current = false
    set(undefined)
  }, [])
  const focusOnOpen = useCallback((target: HTMLElement | null) => {
    if (!focusRequested.current) return
    focusRequested.current = false
    target?.focus({ preventScroll: true })
  }, [])
  const { data: bot } = useQuery(
    {
      ...agentSessionsQuery(host.teamId ?? ''),
      enabled: false,
      select: (rows) => botOfChannel(rows.find((row) => row.sessionId === host.sessionId)),
    },
    queryClient,
  )
  const detailsOpen = useBotDetailsOpen(bot ?? '')
  const incognito = useIncognitoPanel()
  const privateChat = incognito.bot && (incognito.bot === bot || incognito.bot === host.sessionId)
  const occupied = !host.page && (summary || (bot && detailsOpen) || privateChat)
  const owner = JSON.stringify([host.userId, host.teamId])
  const location = JSON.stringify([host.page, host.sessionId])
  const panel =
    saved?.owner === owner && enabled && (saved.pinned || saved.location === location)
      ? saved
      : undefined

  if (saved && !panel) set(undefined)
  const main = panel?.sessionId && panel.sessionId === host.sessionId && !host.page
  const visible = Boolean(panel && !main && !host.dockOpen && !occupied)

  function show(view: CompanionView, sessionId = panel?.sessionId) {
    if (!visible) {
      focusRequested.current = true
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    }
    if (!host.page && privateChat) setIncognitoPanel({ bot: null })
    if (!host.page && bot && detailsOpen) dismissBotDetails(bot)
    if (host.dockOpen) host.closeDock()
    if (summary && !host.page) setChatSummaryOpen(paneId, false)
    set({ owner, location, sessionId, view, pinned: panel?.pinned ?? false })
  }

  return {
    panel,
    visible,
    show,
    focusOnOpen,
    opener,
    close,
    togglePin: () => panel && set({ ...panel, location, pinned: !panel.pinned }),
  }
}

export type BergaCompanion = ReturnType<typeof useBergaCompanion>
export const CompanionContext = createContext<BergaCompanion | null>(null)

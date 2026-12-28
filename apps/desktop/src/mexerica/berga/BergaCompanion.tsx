// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button as BaseButton } from '@base-ui/react/button'
import { Maximize2, PanelRightClose, Pin, PinOff } from 'lucide-react'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../app/localStorage'
import { useWorkspacePane, WorkspacePaneContext } from '../../app/workspace/WorkspacePaneContext'
import { AgentPanel } from '../../components/agent/AgentPanel'
import { useOpenQuestions } from '../../components/agent/summary/useOpenQuestions'
import { useSessionInputRequests } from '../../components/agent/summary/useSessionInputRequests'
import { setSidebarMode } from '../../components/sidebar/sidebarModeStore'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'
import { runtimeStateOf } from '../../lib/agentRuntimeStates'
import { runtimeTurnActive } from '../../lib/runtimeExecution'
import { hasCloudOnboardingBinding } from '../../lib/connectorCategories'
import { MexeriquinhaImage } from '../MexeriquinhaImage'
import { PanelResizeHandle } from '../PanelResizeHandle'

import { FollowUps } from '../mail/FollowUps'

import { ComputerOffer } from './ComputerOffer'
import { LazyTowerFeed } from './LazyTower'
import { BERGA_NAME } from './name'
import { openControlTower } from './navigation'
import { useOpenBergaChat } from './shell'
import './companion.css'

import type { WorkspaceController } from '../../app/workspace/useWorkspaceController'
import type { UserInfo } from '../../types'

type Props = { ws: WorkspaceController; teamId: string; user: UserInfo }

const widthKey = 'mexerica.berga.panelWidth'
const clamp = (width: number) => Math.min(510, Math.max(344, width))

export function BergaCompanionPanel({ ws, teamId, user }: Props) {
  const { panel, visible, close, togglePin, show, focusOnOpen, opener } = ws.companion
  const aside = useRef<HTMLElement>(null)

  useLayoutEffect(() => {
    focusOnOpen(aside.current)
  }, [focusOnOpen])
  function collapse() {
    close()
    requestAnimationFrame(() => opener.current?.focus({ preventScroll: true }))
  }
  const [width, setWidth] = useState(() => clamp(Number(readLocalStorage(widthKey)) || 394))
  const resize = useCallback((size: number) => {
    setWidth(clamp(size))
    writeLocalStorage(widthKey, String(clamp(size)))
  }, [])
  const [offer, setOffer] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  const open = useOpenBergaChat(teamId, user.id, (id) => show('chat', id), false)

  if (!panel || !visible) return null
  const { view, sessionId, pinned } = panel
  const tower = view === 'tower'
  const select = (id: string) => {
    if (id === sessionId) close()
    ws.workspaceActions.selectSession(id, { teamId })
  }

  function expand() {
    close()
    if (tower) openControlTower(teamId)
    else if (sessionId) {
      setSidebarMode(teamId, 0)
      select(sessionId)
    }
  }
  async function chat() {
    if (sessionId) show('chat', sessionId)
    else if (!open.pending && (await open.open()) === 'needs-computer') setOffer(true)
  }

  return (
    <aside
      ref={aside}
      aria-label={BERGA_NAME}
      data-berga-companion=""
      className="bg-surface-panel relative flex min-h-0 min-w-0 shrink-0 flex-col rounded-[14px]"
      style={{ width }}
      onKeyDown={(event) => {
        if (
          event.key !== 'Escape' ||
          event.defaultPrevented ||
          event.nativeEvent.isComposing ||
          !event.currentTarget.contains(event.target as Node)
        )
          return
        if (!tower && sessionId && runtimeTurnActive(runtimeStateOf(sessionId))) return
        event.preventDefault()
        event.stopPropagation()
        collapse()
      }}
      tabIndex={-1}
    >
      <PanelResizeHandle
        label={t('Resize detail sidebar')}
        min={344}
        max={510}
        width={width}
        onWidth={resize}
      />
      <div data-berga-header="" className="flex shrink-0 items-center gap-1 px-3 pt-2.5">
        <MexeriquinhaImage
          art="berga"
          state="livre"
          size={36}
          className="me-1 size-9 object-contain"
        />
        <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold text-primary">
          {BERGA_NAME}
        </h2>
        <IconButton
          size="sm"
          label={pinned ? t('Unpin chat') : t('Pin chat')}
          aria-pressed={pinned}
          className="aria-pressed:bg-state-selected aria-pressed:text-primary"
          icon={pinned ? <PinOff aria-hidden /> : <Pin aria-hidden />}
          onClick={togglePin}
        />
        <IconButton
          size="sm"
          label={t('Expand')}
          icon={<Maximize2 aria-hidden />}
          onClick={expand}
        />
        <IconButton
          size="sm"
          label={t('Collapse')}
          icon={<PanelRightClose aria-hidden />}
          onClick={collapse}
        />
      </div>
      <div
        data-berga-views=""
        className="mx-3 my-2 flex shrink-0 gap-1 rounded-lg bg-surface-sheet p-0.5"
      >
        <BaseButton
          ref={anchor}
          aria-pressed={!tower}
          aria-busy={open.pending}
          onClick={() => void chat()}
        >
          {t('Conversation')}
        </BaseButton>
        <BaseButton aria-pressed={tower} onClick={() => show('tower')}>
          {t('Control tower')}
        </BaseButton>
      </div>
      <ComputerOffer
        anchor={anchor}
        open={offer}
        onOpenChange={setOffer}
        onOpenComputers={() => ws.openSettingsSection('workspace.computers')}
        onOpenTower={() => show('tower')}
      />
      {!tower && sessionId && (
        <FollowUps key={sessionId} scope={{ teamId, userId: user.id }} compact />
      )}
      {sessionId && (
        <div
          className={
            tower
              ? 'hidden'
              : '@container flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-b-[14px]'
          }
        >
          <CompanionChat ws={ws} teamId={teamId} user={user} sessionId={sessionId} open={!tower} />
        </div>
      )}
      {tower && (
        <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
          <LazyTowerFeed
            teamId={teamId}
            userId={user.id}
            expanded={false}
            onOpenConversation={select}
            onOpenInbox={() => {
              setSidebarMode(teamId, 2)
              ws.onSidebarSelect('team.inbox')
            }}
          />
        </div>
      )}
    </aside>
  )
}

/** The real composer and stream, with no inherited page URL, cluster, prompt or import. */
function CompanionChat({
  ws,
  teamId,
  user,
  sessionId,
  open,
}: Props & { sessionId: string; open: boolean }) {
  const pane = useWorkspacePane()
  const input = useSessionInputRequests(sessionId, teamId)
  const questions = useOpenQuestions(sessionId, input)
  const paneId = (pane?.paneId ?? 'primary') + '-berga'
  const close = ws.companion.close
  const change = useCallback(
    (id: string | null, unshown?: string) => {
      if (unshown || !id) close()
      else if (id !== sessionId) ws.workspaceActions.selectSession(id, { teamId })
    },
    [close, sessionId, teamId, ws.workspaceActions],
  )

  return (
    <WorkspacePaneContext.Provider value={pane && { ...pane, paneId }}>
      <AgentPanel
        variant="page"
        open={open}
        userName={user.name}
        teamId={teamId}
        sessionId={sessionId}
        newChatDraftId={paneId}
        isTeamAdmin={ws.currentTeam?.role === 'ADMINISTRATOR'}
        unbound={
          ws.firstRunDevForced ||
          (ws.accounts !== undefined && !hasCloudOnboardingBinding(ws.accounts))
        }
        autoFocusComposer={false}
        focusComposerOnOpen={false}
        openQuestions={questions}
        onSessionChange={change}
        onOpenNuphosLink={ws.stableOpenNuphosLinkFromChat}
        onOpenAgentSettings={() => ws.openSettingsSection('workspace.computers')}
      />
    </WorkspacePaneContext.Provider>
  )
}

// Incognito (MEP-396, MEP-1172): a private chat with a Bot, opened from the
// chat's header in a side panel beside it, with its own composer. The room key
// and the device key stay in the main process; this view sends text for main
// to seal and shows the opened text it gets back. Nothing is saved to disk: the
// room lives in memory while the app runs, so closing and reopening the panel
// brings the same chat back, and "New incognito chat" starts over.
import clsx from 'clsx'
import { HatGlasses, Maximize2, Minimize2, SquarePen, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { useWorkspacePane } from '../../app/workspace/WorkspacePaneContext'
import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { IconButton } from '../../components/ui/icon-button'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'

import { incognitoOpening, setIncognitoPanel, useIncognitoPanel } from './incognito-panel'
import { ConfirmHost, IncognitoComposer, Transcript } from './IncognitoParts'
import { useIncognitoRoom } from './use-incognito-room'
import { usePrivateCapabilities } from './use-private-room'

/** The Incognito button in a Bot chat's header, on the right. Hidden where the server has none. */
export function IncognitoToggle({ bot }: { bot: string }) {
  const { privateRooms } = usePrivateCapabilities()
  const panel = useIncognitoPanel()
  const open = panel.bot === bot

  if (!privateRooms) return null

  return (
    <span className="titlebar-no-drag ml-0.5 flex-shrink-0">
      <IconButton
        data-incognito-toggle=""
        label={open ? t('Close incognito') : t('Incognito: a chat only you and this Bot read')}
        aria-pressed={open}
        icon={<HatGlasses strokeWidth={1.8} aria-hidden />}
        className="text-secondary hover:text-main aria-pressed:bg-state-selected aria-pressed:text-main"
        onClick={() => setIncognitoPanel({ bot: open ? null : bot })}
      />
    </span>
  )
}

/** Incognito beside the Bot's chat: resizable by its left edge, closable, and expandable over the chat. */
export function IncognitoSidePanel({
  teamId,
  bot,
  conversationId,
  foreground,
}: {
  teamId: string
  bot: string
  conversationId: string
  foreground: boolean
}) {
  const { privateRooms } = usePrivateCapabilities()
  const { bot: openFor, expanded, width } = useIncognitoPanel()
  const userId = useCurrentUser()?.id
  const pane = useWorkspacePane()
  const active = foreground && (pane?.active ?? true)
  const [dragging, setDragging] = useState(false)
  const start = useRef<{ x: number; width: number } | null>(null)
  const sessions = useAgentSessions(teamId).data
  // Undefined until the Bots are listed: the room waits for the Bot's computer to be known.
  const runtimeId = sessions && (sessions.find((row) => row.sessionId === bot)?.runtimeId ?? null)

  useEffect(() => {
    if (!dragging) return
    const move = (event: PointerEvent) => {
      if (start.current)
        setIncognitoPanel({ width: start.current.width + start.current.x - event.clientX })
    }
    const stop = () => setDragging(false)

    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)

    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
    }
  }, [dragging])

  if (openFor !== bot || !privateRooms) return null

  return (
    <aside
      data-incognito-panel={expanded ? 'expanded' : 'side'}
      aria-label={t('Incognito')}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) setIncognitoPanel({ bot: null })
      }}
      style={expanded ? undefined : { width }}
      className={clsx(
        'flex min-h-0 flex-col border-l border-line-subtle bg-surface-sheet',
        expanded ? 'absolute inset-0 z-20' : 'relative flex-shrink-0',
      )}
    >
      {!expanded && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={t('Resize incognito')}
          onPointerDown={(event) => {
            event.preventDefault()
            start.current = { x: event.clientX, width }
            setDragging(true)
          }}
          className="group absolute inset-y-0 -left-1.5 z-10 flex w-3 cursor-col-resize items-center justify-center"
        >
          <div
            aria-hidden
            className={clsx(
              'h-9 w-1 rounded-full transition-colors motion-reduce:transition-none',
              dragging ? 'bg-line-brand' : 'bg-transparent group-hover:bg-line-brand/60',
            )}
          />
        </div>
      )}
      <IncognitoRoom
        key={JSON.stringify([bot, incognitoOpening()])}
        bot={bot}
        runtimeId={runtimeId}
        expanded={expanded}
        scope={JSON.stringify([userId, teamId, conversationId])}
        active={Boolean(userId) && active}
      />
    </aside>
  )
}

function IncognitoRoom({
  bot,
  runtimeId,
  expanded,
  scope,
  active,
}: {
  bot: string
  runtimeId: string | null | undefined
  expanded: boolean
  scope: string
  active: boolean
}) {
  const room = useIncognitoRoom(bot, runtimeId, scope, active)
  const ready = room.stage.kind === 'ready'
  const interrupted = room.stage.kind === 'interrupted'

  return (
    <>
      <div className="flex h-10 flex-shrink-0 items-center gap-1 border-b border-line-subtle px-3">
        <HatGlasses aria-hidden className="size-4 text-tertiary" strokeWidth={1.8} />
        <h2 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-primary">
          {t('Incognito')}
        </h2>
        <IconButton
          size="sm"
          label={t('New incognito chat')}
          icon={<SquarePen aria-hidden />}
          disabled={!ready && !interrupted}
          onClick={room.restart}
        />
        <IconButton
          size="sm"
          label={expanded ? t('Restore') : t('Expand')}
          icon={expanded ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
          onClick={() => setIncognitoPanel({ expanded: !expanded })}
        />
        <IconButton
          size="sm"
          label={t('Close')}
          icon={<X aria-hidden />}
          onClick={() => setIncognitoPanel({ bot: null })}
        />
      </div>
      {room.stage.kind === 'confirm' ? (
        <ConfirmHost
          host={room.stage.host}
          again={room.stage.again}
          onConfirm={() => room.stage.kind === 'confirm' && room.confirm(room.stage.host)}
        />
      ) : (
        <Transcript
          messages={room.messages}
          waiting={room.waiting}
          starting={room.stage.kind === 'starting'}
          interrupted={interrupted}
        />
      )}
      <IncognitoComposer disabled={!ready} onSend={room.send} />
    </>
  )
}

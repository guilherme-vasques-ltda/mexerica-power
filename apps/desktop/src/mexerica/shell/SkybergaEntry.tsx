// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { useCallback, useEffect, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { MexeriquinhaImage } from '../MexeriquinhaImage'
import { acceptSnapshot } from '../skyberga/bridge.ts'
import { NO_ACTIVITY, barView } from '../skyberga/bar-view.ts'
import { sky } from '../skyberga/copy.ts'
import { openHere } from '../skyberga/opener.ts'
import { resolveSkybergaPreloadApi } from '../skyberga/preload-adapter.ts'
import { railText } from '../skyberga/rail-copy.ts'
import { onSettingsSaved } from '../skyberga/settings-guard.ts'

import { useGrantNotice } from './GrantNotice'
import { RailButton } from './RailButton'

import type { BarUpdate } from '../../../../../packages/skyberga/src/bar.ts'
import type { MexeriquinhaState } from '../mexeriquinhaState.ts'
import type { SkybergaBridge, SkybergaSettingsBridge, SessionSnapshot } from '../skyberga/bridge.ts'
import type { DesktopBridge } from '../skyberga/desktop-bridge.ts'
import type { Grants } from './GrantNotice'
import type { ReactNode } from 'react'

export type EntryBridge = {
  settings: Pick<SkybergaSettingsBridge, 'load' | 'update'>
  session: Pick<SkybergaBridge, 'getSnapshot' | 'onSnapshot'>
  host?: Pick<DesktopBridge['host'], 'bar' | 'onBar' | 'request' | 'opening'>
}
type Status = 'off' | 'ready' | 'working' | 'needed'
/** Skyberga said as a menu row: its state in words and what a click does. */
export type SkybergaRow = { label: string; status: Status | 'unknown'; open: () => void }

const FACE: Record<Status, MexeriquinhaState> = {
  off: 'livre',
  ready: 'livre',
  working: 'trabalhando',
  needed: 'precisa-resposta',
}

function appBridge(): EntryBridge | null {
  const api = resolveSkybergaPreloadApi()

  if (!api) return null
  const { host } = (window as unknown as { mexericaSkyberga: Pick<EntryBridge, 'host'> })
    .mexericaSkyberga

  return { settings: api.settings, session: api.session, host }
}

/** The session on the screen and what the bar says of it, or null with none open. */
function useSession(bridge: EntryBridge | null) {
  const [snapshot, setSnapshot] = useState<SessionSnapshot | null>(null)
  const [update, setUpdate] = useState<BarUpdate>(NO_ACTIVITY)
  const id = snapshot && snapshot.state !== 'stopped' ? snapshot.sessionId : null

  useEffect(() => {
    if (!bridge) return
    let live = true
    const take = (next: SessionSnapshot | null) => {
      if (live && next) setSnapshot((now) => acceptSnapshot(now, next))
    }
    const off = bridge.session.onSnapshot(take)

    void bridge.session.getSnapshot().then(take)

    return () => {
      live = false
      off()
    }
  }, [bridge])
  useEffect(() => {
    const host = bridge?.host

    if (!host || !id) return
    let live = true
    let told = false
    const off = host.onBar((next) => {
      told = true
      setUpdate(next)
    })

    void host.bar().then((next) => {
      if (live && !told) setUpdate(next ?? NO_ACTIVITY)
    })

    return () => {
      live = false
      off()
    }
  }, [bridge, id])

  return id ? { snapshot, update } : null
}

/**
 * The one way into Skyberga: its face on the app rail. A click turns it on, when it is off, and
 * opens the bar in the conversation on the screen. It is turned off only in Settings › Skyberga.
 */
export function SkybergaEntry({
  bridge: given,
  grants,
  render,
}: {
  bridge?: EntryBridge | null
  grants?: Grants
  /** Draws it somewhere else than the rail's button; called with nothing while there is none. */
  render?: (row?: SkybergaRow) => ReactNode
}) {
  const [bridge] = useState(() => (given === undefined ? appBridge() : given))
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [unread, setUnread] = useState(false)
  const permission = useGrantNotice(grants)
  const session = useSession(bridge)

  function read(settings: { enabled: boolean }) {
    setEnabled(settings.enabled)
    setUnread(false)
    setFailed(false)
  }
  const refresh = useCallback(() => {
    if (!bridge) return
    bridge.settings.load().then(read, () => setUnread(true))
  }, [bridge])

  useEffect(() => {
    refresh()
    window.addEventListener('focus', refresh)
    // Settings opens in this same window, which then never loses focus.
    const off = onSettingsSaved(read)

    return () => {
      window.removeEventListener('focus', refresh)
      off()
    }
  }, [refresh])

  if (!bridge || (enabled === null && !unread)) return <>{render?.()}</>
  const view = session && barView(session)
  const live = session?.update.live ?? null
  const liveNeeds = live === 'needs' && session?.snapshot?.state !== 'paused_human'
  const status: Status = !enabled
    ? 'off'
    : view?.attention || liveNeeds
      ? 'needed'
      : view?.running || live === 'listening' || live === 'speaking'
        ? 'working'
        : 'ready'

  async function open() {
    if (!bridge || busy) return
    setBusy(true)
    setFailed(false)
    if (enabled && !session && openHere()) bridge.host?.opening()
    try {
      // Settings can have turned it off since this icon last looked.
      const now = await bridge.settings.load()

      if (!now.enabled) await bridge.settings.update({ enabled: true })
      setEnabled(true)
      const up = now.enabled ? await bridge.session.getSnapshot() : null

      if (up && up.state !== 'stopped') {
        bridge.host?.request({ type: 'show' })

        return
      }
      const here = openHere()

      if (here) return await here()
      if (!now.enabled && (await permission.check())) return
      toast.info(railText('Open one of your conversations, then click Skyberga again.'))
    } catch {
      setFailed(true)
      toast.error(railText('Skyberga could not be switched. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  /** What the work says comes first, and then what Live says while there is none. */
  function shortOf() {
    if (!view || view.attention || view.running) return view?.short ?? ''
    if (liveNeeds) return sky('I need you')
    if (live === 'speaking') return sky('Speaking')

    return live === 'listening' ? sky('Listening') : view.short
  }

  const label = failed
    ? railText('Skyberga could not be switched. Try again.')
    : enabled === null
      ? railText('Skyberga: could not check. Click to try again.')
      : status === 'off'
        ? railText('Skyberga: off')
        : view
          ? `Skyberga: ${shortOf()}`
          : railText('Skyberga: on')

  if (render)
    return (
      <>
        {render({ label, status: enabled === null ? 'unknown' : status, open: () => void open() })}
        {permission.dialog}
      </>
    )

  return (
    <>
      <RailButton
        label={label}
        data-skyberga-entry={enabled === null ? 'unknown' : status}
        aria-busy={busy || undefined}
        className={clsx(!enabled && 'opacity-55 grayscale')}
        icon={
          <MexeriquinhaImage
            art="berga"
            state={FACE[status]}
            size={26}
            className="size-[26px] object-contain"
          />
        }
        badge={
          status === 'working' || status === 'needed' ? (
            <span
              aria-hidden
              className={clsx(
                'absolute end-1 top-1 size-2 rounded-full ring-2 ring-[var(--color-appBg)]',
                status === 'needed' ? 'bg-status-attention' : 'bg-action-primary',
              )}
            />
          ) : undefined
        }
        onClick={() => void open()}
      />
      {permission.dialog}
    </>
  )
}

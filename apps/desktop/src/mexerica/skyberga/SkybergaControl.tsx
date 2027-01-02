// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useRef, useState } from 'react'

import { useVoiceDictation } from '../../components/agent/panel/useVoiceDictation'
import { useStableCallback } from '../../hooks/useStableCallback'
import { requestSettingsSection } from '../settings-link/openSettings'

import { desktopBridge, settingsDestination, SKYBERGA_SECTION } from './desktop-bridge.ts'
import { useGrantNotice } from '../shell/GrantNotice'
import { offerOpen } from './opener.ts'
import { OpenNotice } from './OpenNotice'
import { useOpenNotice } from './useOpenNotice.ts'

import type { Asked, HostEvent } from '../../../electron/main/mexerica/skyberga/host-wire.ts'
import type { DesktopBridge } from './desktop-bridge.ts'

/**
 * What Skyberga needs from the app's window, whatever page it shows: the way to open it, the
 * microphone of the account, and Settings.
 */
export function SkybergaControl({ teamId }: { teamId: string }) {
  const [bridge] = useState(() => desktopBridge())

  return bridge ? <Control teamId={teamId} bridge={bridge} /> : null
}

function Control({ teamId, bridge }: { bridge: DesktopBridge; teamId: string }) {
  const { api, host } = bridge
  const waiting = useRef(false)
  const notice = useOpenNotice(() => host.availability())
  const permission = useGrantNotice()
  const session = useRef<string | null>(null)
  const voice = useVoiceDictation({
    teamId,
    // A take that ended on its own, at the longest one allowed, waits in the box instead.
    onText: (text, { send: whole }) => {
      if (session.current)
        host.voice(session.current, {
          type: 'transcript',
          text,
          ...(whole ? { send: true } : {}),
        })
    },
  })
  const receive = useStableCallback((event: HostEvent) => {
    const { request, sessionId } = event

    switch (request.type) {
      case 'bar':
      case 'barState':
      case 'show':
      case 'point':
      case 'numbers':
      case 'carryOn':
      case 'watchStart':
      case 'watchStop':
      case 'watchAgain':
      case 'watchResume':
      case 'holdShown':
      case 'holdYes':
      case 'holdCancel':
      case 'holdHidden':
      case 'clearInk':
      case 'context':
      case 'takeFocus':
      case 'releaseFocus':
      case 'close':
      case 'send':
        return
      case 'settings':
        settingsDestination(request.part)
        requestSettingsSection(SKYBERGA_SECTION)
        break
      case 'startVoice':
        session.current = sessionId
        void voice.start()
        break
      case 'stopVoice':
        if (session.current === sessionId) voice.stop({ send: true })
        break
      case 'cancelVoice':
        if (session.current === sessionId) voice.cancel()
        break
    }
  })

  useEffect(() => host.onRequest(receive), [host, receive])
  useEffect(() => {
    if (session.current) host.voice(session.current, { type: 'phase', phase: voice.phase.kind })
  }, [host, voice.phase.kind])
  const cancel = voice.cancel

  useEffect(
    () =>
      api.session.onSnapshot((snapshot) => {
        if (
          session.current &&
          (snapshot.sessionId !== session.current || snapshot.state === 'stopped')
        ) {
          session.current = null
          cancel()
        }
      }),
    [api, cancel],
  )
  async function open() {
    if (waiting.current) return
    waiting.current = true
    notice.show(null)
    try {
      const settings = await api.settings.load()

      if (!settings.enabled) {
        requestSettingsSection(SKYBERGA_SECTION)

        return
      }
      const chat = await host.chat(teamId)

      if ('refused' in chat) return notice.show(chat.refused)
      const { conversationId } = chat
      const result = await api.session.command({ type: 'start', conversationId })

      // On from the start, so this may be the first time it needs what macOS has to allow.
      if (result.ok) {
        // Asked for from the menu bar, this window may be behind everything else.
        if (await permission.check()) window.focus()

        return
      }
      if (result.error === 'busy_session') notice.show('busy')
      else await notice.explain()
    } catch {
      await notice.explain()
    } finally {
      waiting.current = false
    }
  }
  const openFromIcon = useStableCallback(open)
  const answer = useStableCallback((asked: Asked) => {
    if (asked === 'open') void open()
    else requestSettingsSection(SKYBERGA_SECTION)
  })

  useEffect(() => offerOpen(openFromIcon), [openFromIcon])
  useEffect(() => host.onAsked(answer), [host, answer])

  async function reconnect() {
    await window.api.mexericaConnectComputer().catch(() => undefined)
    notice.recheck()
  }

  if (!notice.reason) return permission.dialog

  return (
    <div className="fixed bottom-4 start-16 z-50 flex max-w-sm items-center gap-2 rounded-xl border border-border bg-surface p-3 shadow-lg">
      {permission.dialog}
      {notice.reason && (
        <OpenNotice
          reason={notice.reason}
          actions={{
            retry: () => void open(),
            reconnect: () => void reconnect(),
            settings: () => requestSettingsSection(SKYBERGA_SECTION),
            restart: () => void window.api.appRelaunch(),
            close: () => notice.show(null),
          }}
        />
      )}
    </div>
  )
}

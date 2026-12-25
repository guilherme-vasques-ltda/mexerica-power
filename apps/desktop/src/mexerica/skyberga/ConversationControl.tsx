import { Accessibility } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { useWorkspacePane } from '../../app/workspace/WorkspacePaneContext'
import { useVoiceDictation } from '../../components/agent/panel/useVoiceDictation'
import { Button } from '../../components/ui/button'
import { useStableCallback } from '../../hooks/useStableCallback'
import { requestSettingsSection } from '../settings-link/openSettings'

import { sky } from './copy.ts'
import { desktopBridge, settingsDestination, SKYBERGA_SECTION } from './desktop-bridge.ts'
import { useGrantNotice } from '../shell/GrantNotice'
import { OpenNotice } from './OpenNotice'
import { useOpenNotice } from './useOpenNotice.ts'

import type { HostEvent } from '../../../electron/main/mexerica/skyberga/host-wire.ts'
import type { DesktopBridge } from './desktop-bridge.ts'

type Props = {
  teamId: string
  conversationId: string
  send: (text: string) => boolean | Promise<boolean>
}

export function ConversationControl(props: Props) {
  const [bridge] = useState(() => desktopBridge())
  const active = useWorkspacePane()?.active ?? true

  return active && bridge ? <Control {...props} bridge={bridge} /> : null
}

function Control({ teamId, conversationId, send, bridge }: { bridge: DesktopBridge } & Props) {
  const { api, host } = bridge
  const [error, setError] = useState<string | null>(null)
  const [waiting, setWaiting] = useState(false)
  const notice = useOpenNotice(() => host.availability())
  const permission = useGrantNotice()
  const session = useRef<string | null>(null)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
    }
  }, [])
  const dispatchSend = (text: string, sessionId: string) => {
    const result = send(text)
    const fail = () => {
      // The panel already emptied its box: the words go back there, to send again.
      host.voice(sessionId, { type: 'transcript', text })
      if (mounted.current) setError(sky('I could not reach Mexerica. Nothing was done.'))
    }

    if (typeof result === 'boolean') {
      if (result) setError(null)
      else fail()

      return
    }
    setError(null)
    void result.then((ok) => {
      if (!ok) fail()
    }, fail)
  }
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
    if (event.teamId !== teamId || event.conversationId !== conversationId) return
    const { request, sessionId } = event

    switch (request.type) {
      case 'bar':
      case 'barState':
      case 'holdShown':
      case 'holdCancel':
      case 'holdHidden':
      case 'cropAck':
      case 'cropCheck':
      case 'cropReady':
      case 'clearInk':
      case 'context':
      case 'releaseFocus':
      case 'close':
        return
      case 'send':
        dispatchSend(request.text, sessionId)
        break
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
    if (waiting) return
    setWaiting(true)
    setError(null)
    notice.show(null)
    try {
      const settings = await api.settings.load()

      if (!settings.enabled) {
        requestSettingsSection(SKYBERGA_SECTION)

        return
      }
      const result = await api.session.command({ type: 'start', conversationId })

      // On from the start, so this may be the first time it needs what macOS has to allow.
      if (result.ok) return await permission.check()
      if (result.error === 'busy_session') notice.show('busy')
      else await notice.explain()
    } catch {
      await notice.explain()
    } finally {
      setWaiting(false)
    }
  }

  async function reconnect() {
    await window.api.mexericaConnectComputer().catch(() => undefined)
    notice.recheck()
  }

  return (
    <div className="flex items-center justify-end gap-2">
      {permission.dialog}
      {error && (
        <span role="alert" className="text-xs text-status-danger">
          {error}
        </span>
      )}
      {notice.reason ? (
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
      ) : (
        <Button variant="ghost" size="xs" disabled={waiting} onClick={() => void open()}>
          <Accessibility className="size-3.5" aria-hidden />
          {sky('Open Skyberga')}
        </Button>
      )}
    </div>
  )
}

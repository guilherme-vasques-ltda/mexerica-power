import { Accessibility } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { useWorkspacePane } from '../../app/workspace/WorkspacePaneContext'
import { useVoiceDictation } from '../../components/agent/panel/useVoiceDictation'
import { Button } from '../../components/ui/button'
import { useStableCallback } from '../../hooks/useStableCallback'
import { requestSettingsSection } from '../settings-link/openSettings'

import { sky } from './copy.ts'
import { desktopBridge, settingsDestination, SKYBERGA_SECTION } from './desktop-bridge.ts'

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
  const session = useRef<string | null>(null)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
    }
  }, [])
  const dispatchSend = (text: string) => {
    const result = send(text)
    const fail = () => {
      if (mounted.current) setError(sky('I could not reach Mexerica. Nothing was done.'))
    }

    if (typeof result === 'boolean') {
      setError(result ? null : sky('I could not reach Mexerica. Nothing was done.'))

      return
    }
    setError(null)
    void result.then((ok) => {
      if (!ok) fail()
    }, fail)
  }
  const voice = useVoiceDictation({
    teamId,
    onText: (text) => {
      if (session.current) host.voice(session.current, { type: 'transcript', text })
    },
  })
  const receive = useStableCallback((event: HostEvent) => {
    if (event.teamId !== teamId || event.conversationId !== conversationId) return
    const { request, sessionId } = event

    switch (request.type) {
      case 'cropAck':
      case 'cropCheck':
      case 'cropReady':
      case 'clearInk':
      case 'context':
      case 'releaseFocus':
      case 'close':
        return
      case 'send':
        dispatchSend(request.text)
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
        if (session.current === sessionId) voice.stop()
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
    try {
      const settings = await api.settings.load()

      if (!settings.enabled) {
        requestSettingsSection(SKYBERGA_SECTION)

        return
      }
      const result = await api.session.command({ type: 'start', conversationId })

      if (!result.ok)
        setError(
          sky(
            result.error === 'busy_session'
              ? 'This Mac is already in use'
              : 'Skyberga is not available here',
          ),
        )
    } catch {
      setError(sky('Skyberga is not available here'))
    } finally {
      setWaiting(false)
    }
  }

  return (
    <div className="flex items-center justify-end gap-2">
      {error && (
        <span role="alert" className="text-xs text-status-danger">
          {error}
        </span>
      )}
      <Button variant="ghost" size="xs" disabled={waiting} onClick={() => void open()}>
        <Accessibility className="size-3.5" aria-hidden />
        {sky('Open Skyberga')}
      </Button>
    </div>
  )
}

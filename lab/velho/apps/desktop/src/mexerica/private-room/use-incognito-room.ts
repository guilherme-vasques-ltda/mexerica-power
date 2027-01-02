// The state of one incognito chat (MEP-1172): opening the room, the one
// confirmation a Bot on another computer needs, reading, sending and waiting
// for the Bot's answer. Rooms live in memory while the app runs, never on disk.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { parseAtlasError } from '../../api/errors'
import { toast, toastManager } from '../../components/ui/toast'
import { t } from '../../i18n'
import { announce } from '../a11y/announce'

import { hostUnavailableText, privateFailureText } from './failure'
import {
  incognitoOpening,
  incognitoPanel,
  setIncognitoPanel,
  takeIncognitoClick,
} from './incognito-panel'

import type { PrivateHost, PrivateMessage } from './contract'

const POLL_MS = 3000
/** The Bot's computer gives its agent five minutes; past that, no answer is coming. */
const ANSWER_MS = 6 * 60 * 1000

/** One room per Bot while the app runs; never written anywhere. */
const rooms = new Map<string, string>()

type Stage =
  | { kind: 'starting' | 'interrupted' }
  | { kind: 'confirm'; host: PrivateHost; again?: true }
  | { kind: 'ready' }

/** Says why Incognito did not open, only while the window that asked is in view: an error stays
 *  until dismissed, and a window hidden with it would greet the person with it when it returns. */
function sayRefused(err: unknown) {
  if (document.hidden) return
  const id = toast.apiError(t('Incognito did not open'), err, {
    safeDescription: privateFailureText,
  })

  if (id)
    document.addEventListener('visibilitychange', () => toastManager.close(id), { once: true })
}

/** `runtimeId`: undefined while the Bot is still loading, null when it has no computer. */
export function useIncognitoRoom(
  bot: string,
  known: string | null | undefined,
  scope: string,
  active: boolean,
) {
  const runtimeId = known ?? undefined
  const [room, setRoom] = useState<string | null>(() => rooms.get(bot) ?? null)
  const [stage, setStage] = useState<Stage>(() =>
    rooms.has(bot) ? { kind: 'ready' } : { kind: 'starting' },
  )
  const [messages, setMessages] = useState<PrivateMessage[]>([])
  const [waiting, setWaiting] = useState<number | null>(null)
  const after = useRef(0)
  const current = useRef<symbol | null>(null)
  const context = useMemo(() => ({ active, known, scope }), [active, known, scope])
  const [startedIn, setStartedIn] = useState<typeof context | null>(null)

  useLayoutEffect(
    () => () => {
      current.current = null
    },
    [context],
  )

  const opened = useCallback(
    (next: string) => {
      rooms.set(bot, next)
      after.current = 0
      setMessages([])
      setRoom(next)
      setStage({ kind: 'ready' })
    },
    [bot],
  )

  /**
   * Opens the room. With no confirmation main decides alone (this computer, or
   * the pinned host); a confirmation names the device and code the person saw,
   * and if main finds another key by then, the new code is shown to check again.
   */
  const begin = useCallback(
    async (confirmed?: { deviceId: string; fingerprint: string }) => {
      if (!context.active || incognitoPanel().bot !== bot) return
      const attempt = Symbol('incognito opening')
      const opening = incognitoOpening()
      const stillCurrent = () => current.current === attempt && incognitoOpening() === opening
      const failed = (err: unknown) => {
        if (!stillCurrent()) return
        sayRefused(err)
        setIncognitoPanel({ bot: null })
      }

      current.current = attempt
      setStartedIn(context)
      try {
        const host = confirmed ? null : await window.api.mexericaPrivateHost(runtimeId)

        if (!stillCurrent()) return
        if (host?.needsConfirmation) {
          setStage({ kind: 'confirm', host })

          return
        }
        const result = await window.api.mexericaPrivateCreate(bot, runtimeId, confirmed)

        if (stillCurrent()) opened(result.room)
      } catch (err) {
        if (!stillCurrent()) return
        if (confirmed && parseAtlasError(err).code === 'private_needs_confirmation')
          await window.api.mexericaPrivateHost(runtimeId).then((host) => {
            if (stillCurrent()) setStage({ kind: 'confirm', host, again: true })
          }, failed)
        else failed(err)
      }
    },
    [context, bot, runtimeId, opened],
  )

  const confirm = (host: PrivateHost) =>
    startedIn === context && void begin({ deviceId: host.deviceId, fingerprint: host.fingerprint })

  // Starts once per Bot, after the panel shows; a new chat starts again by its own button. A panel
  // left open closes instead: opening reads the Vault key, and macOS may ask for a password then.
  const started = useRef(rooms.has(bot))

  useEffect(() => {
    if (!active || started.current || known === undefined) return
    const timer = setTimeout(() => {
      started.current = true
      if (takeIncognitoClick()) void begin()
      else if (incognitoPanel().bot === bot) setIncognitoPanel({ bot: null })
    }, 0)

    return () => clearTimeout(timer)
  }, [active, begin, bot, known])

  const read = useCallback(async () => {
    if (!room) return
    try {
      const next = await window.api.mexericaPrivateRead(room, after.current)

      after.current = next.nextAfter
      if (!next.messages.length) return
      setMessages((prev) => [...prev, ...next.messages])
      if (next.messages.some((message) => message.role === 'assistant')) {
        setWaiting(null)
        announce(t('The Bot answered'))
      }
    } catch {
      // The next poll tries again; a failure to send is the one the person hears about.
    }
  }, [room])

  useEffect(() => {
    if (!room) return
    void read()
    const timer = setInterval(() => void read(), POLL_MS)

    return () => clearInterval(timer)
  }, [room, read])

  useEffect(() => {
    if (waiting === null) return
    const timer = setTimeout(() => {
      setWaiting(null)
      toast.error(t('The Bot did not answer'), hostUnavailableText())
    }, ANSWER_MS)

    return () => clearTimeout(timer)
  }, [waiting])

  const send = async (text: string) => {
    if (!room) return false
    try {
      await window.api.mexericaPrivateSend(room, text)
      setWaiting(Date.now())
      void read()

      return true
    } catch (err) {
      toast.apiError(t('Could not send the message'), err, { safeDescription: privateFailureText })

      return false
    }
  }

  const restart = () => {
    rooms.delete(bot)
    setStage({ kind: 'starting' })
    setRoom(null)
    setMessages([])
    setWaiting(null)
    void begin()
  }

  const visibleStage: Stage =
    stage.kind !== 'ready' && startedIn && startedIn !== context ? { kind: 'interrupted' } : stage

  return { stage: visibleStage, messages, waiting: waiting !== null, send, confirm, restart }
}

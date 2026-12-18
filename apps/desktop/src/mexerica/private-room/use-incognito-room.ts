// The state of one incognito chat (MEP-1172): opening the room, the one
// confirmation a Bot on another computer needs, reading, sending and waiting
// for the Bot's answer. Rooms live in memory while the app runs, never on disk.
import { useCallback, useEffect, useRef, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { announce } from '../a11y/announce'

import { hostUnavailableText, privateFailureText } from './failure'
import { setIncognitoPanel } from './incognito-panel'

import type { PrivateHost, PrivateMessage } from './contract'

const POLL_MS = 3000
/** The Bot's computer gives its agent five minutes; past that, no answer is coming. */
const ANSWER_MS = 6 * 60 * 1000

/** One room per Bot while the app runs; never written anywhere. */
const rooms = new Map<string, string>()

type Stage = { kind: 'starting' } | { kind: 'confirm'; host: PrivateHost } | { kind: 'ready' }

/** `runtimeId`: undefined while the Bot is still loading, null when it has no computer. */
export function useIncognitoRoom(bot: string, known: string | null | undefined) {
  const runtimeId = known ?? undefined
  const [room, setRoom] = useState<string | null>(() => rooms.get(bot) ?? null)
  const [stage, setStage] = useState<Stage>(() =>
    rooms.has(bot) ? { kind: 'ready' } : { kind: 'starting' },
  )
  const [messages, setMessages] = useState<PrivateMessage[]>([])
  const [waiting, setWaiting] = useState<number | null>(null)
  const after = useRef(0)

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

  const create = useCallback(
    async (confirmed: boolean) => {
      try {
        opened((await window.api.mexericaPrivateCreate(bot, runtimeId, confirmed)).room)
      } catch (err) {
        toast.apiError(t('Incognito did not open'), err, { safeDescription: privateFailureText })
        setIncognitoPanel({ bot: null })
      }
    },
    [bot, runtimeId, opened],
  )

  const begin = useCallback(async () => {
    try {
      const host = await window.api.mexericaPrivateHost(runtimeId)

      if (host.needsConfirmation) setStage({ kind: 'confirm', host })
      else await create(false)
    } catch (err) {
      toast.apiError(t('Incognito did not open'), err, { safeDescription: privateFailureText })
      setIncognitoPanel({ bot: null })
    }
  }, [runtimeId, create])

  // Starts once per Bot, after the panel shows; a new chat starts again by its own button.
  const started = useRef(rooms.has(bot))

  useEffect(() => {
    if (started.current || known === undefined) return
    const timer = setTimeout(() => {
      started.current = true
      void begin()
    }, 0)

    return () => clearTimeout(timer)
  }, [begin, known])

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

  return { stage, messages, waiting: waiting !== null, send, create, restart }
}

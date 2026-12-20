import { useEffect, useRef, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { chatImageFailureText } from './chatImageCopy'

import type {
  ChatImageDraft,
  ChatImageResult,
  ChatImageScope,
} from '../../../shared/mexerica/chat-images'

export type ChatImagePhase = 'idle' | 'preparing' | 'ready' | 'running'

function forget(approvalId: string | undefined) {
  if (approvalId) void window.api.imageStudioCancel(approvalId).catch(() => {})
}

/**
 * One request at a time: prepare only reserves an approval and sends nothing; run spends it once.
 * Leaving (back, close, another conversation) cancels the approval, and a late answer is dropped.
 */
export function useChatImageRequest(scope: ChatImageScope) {
  const [phase, setPhase] = useState<ChatImagePhase>('idle')
  const live = useRef<{ round: number; approvalId?: string; busy?: boolean }>({ round: 0 })

  useEffect(() => {
    const current = live.current

    return () => {
      current.round++
      forget(current.approvalId)
      current.approvalId = undefined
    }
  }, [])

  function discard() {
    live.current.round++
    live.current.busy = false
    forget(live.current.approvalId)
    live.current.approvalId = undefined
    setPhase('idle')
  }

  async function prepare(draft: ChatImageDraft): Promise<boolean> {
    if (phase !== 'idle' || live.current.busy) return false
    const round = ++live.current.round

    live.current.busy = true
    setPhase('preparing')
    try {
      const prepared = await window.api.imageStudioPrepare(scope, draft)

      if (round !== live.current.round) {
        if (prepared.ok) forget(prepared.approvalId)

        return false
      }
      live.current.busy = false
      if (!prepared.ok) {
        const text = chatImageFailureText(prepared.reason)

        if (text) toast.error(text)
        setPhase('idle')

        return false
      }
      live.current.approvalId = prepared.approvalId
      setPhase('ready')

      return true
    } catch (error) {
      if (round === live.current.round) {
        live.current.busy = false
        toast.apiError(t('Could not create the image.'), error)
        setPhase('idle')
      }

      return false
    }
  }

  async function run(): Promise<ChatImageResult | undefined> {
    const approvalId = live.current.approvalId

    if (phase !== 'ready' || !approvalId || live.current.busy) return undefined
    const round = ++live.current.round

    live.current.busy = true
    setPhase('running')
    try {
      const result = await window.api.imageStudioRun(approvalId)

      if (round !== live.current.round) return undefined
      live.current.approvalId = undefined
      live.current.busy = false
      setPhase('idle')
      if (!result.ok) {
        const text = chatImageFailureText(result.reason)

        if (text) {
          if (result.reason === 'saved_pending_access') toast.info(text)
          else toast.error(text)
        }
      }

      return result
    } catch (error) {
      if (round !== live.current.round) return undefined
      live.current.approvalId = undefined
      live.current.busy = false
      setPhase('idle')
      toast.apiError(t('Could not create the image.'), error)

      return undefined
    }
  }

  return { phase, prepare, run, discard }
}

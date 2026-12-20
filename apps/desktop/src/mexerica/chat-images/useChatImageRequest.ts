import { useEffect, useRef, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { chatImageFailureText } from './chatImageCopy'
import { CHAT_IMAGE_PROVIDER_NAMES, chatImageQuote } from './chatImageDirect'

import type {
  ChatImageFailure,
  ChatImagePrepared,
  ChatImageResult,
  ChatImageScope,
} from '../../../shared/mexerica/chat-images'
import type { ChatImageQuote } from './chatImageDirect'
import type { ChatImageRequest } from './chatImageDraft'

export type ChatImagePhase = 'idle' | 'preparing' | 'ready' | 'running'

function forget(approvalId: string | undefined) {
  if (approvalId) void window.api.imageStudioCancel(approvalId).catch(() => {})
}

/**
 * One request at a time: prepare only reserves an approval and sends nothing; run spends it once.
 * Leaving (back, close, another conversation) cancels the approval, and a late answer is dropped.
 */
const unavailable: ChatImageFailure = { ok: false, reason: 'unavailable' }

async function prepareRequest(
  scope: ChatImageScope,
  request: ChatImageRequest,
): Promise<{ approvalId: string; quote?: ChatImageQuote } | ChatImageFailure> {
  if (request.kind === 'openai') {
    const prepared: ChatImagePrepared = await window.api.imageStudioPrepare(scope, request.draft)

    return prepared.ok ? { approvalId: prepared.approvalId } : prepared
  }
  const api = window.api

  if (typeof api.imageStudioDirectPrepare !== 'function') return unavailable
  const prepared = await api.imageStudioDirectPrepare(scope, request.draft)

  if (!prepared.ok) return prepared
  const quote = chatImageQuote(prepared, {
    providerId: request.draft.providerId,
    model: request.draft.model,
    operation: request.draft.sourceId ? 'edit' : 'create',
  })

  if (!quote) {
    forget(prepared.approvalId)

    return unavailable
  }

  return { approvalId: prepared.approvalId, quote }
}

export function useChatImageRequest(scope: ChatImageScope) {
  const [phase, setPhase] = useState<ChatImagePhase>('idle')
  const [quote, setQuote] = useState<ChatImageQuote>()
  const live = useRef<{ round: number; approvalId?: string; busy?: boolean; provider?: string }>({
    round: 0,
  })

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
    setQuote(undefined)
    setPhase('idle')
  }

  async function prepare(request: ChatImageRequest): Promise<boolean> {
    if (phase !== 'idle' || live.current.busy) return false
    const round = ++live.current.round

    live.current.busy = true
    live.current.provider =
      request.kind === 'direct' ? CHAT_IMAGE_PROVIDER_NAMES[request.provider] : undefined
    setPhase('preparing')
    try {
      const prepared = await prepareRequest(scope, request)

      if (round !== live.current.round) {
        if ('approvalId' in prepared) forget(prepared.approvalId)

        return false
      }
      live.current.busy = false
      if (!('approvalId' in prepared)) {
        const text = chatImageFailureText(prepared.reason, live.current.provider)

        if (text) toast.error(text)
        setPhase('idle')

        return false
      }
      live.current.approvalId = prepared.approvalId
      setQuote(prepared.quote)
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
      setQuote(undefined)
      setPhase('idle')
      if (!result.ok) {
        const text = chatImageFailureText(result.reason, live.current.provider)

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
      setQuote(undefined)
      setPhase('idle')
      toast.apiError(t('Could not create the image.'), error)

      return undefined
    }
  }

  return { phase, quote, prepare, run, discard }
}

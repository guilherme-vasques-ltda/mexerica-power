// MEP-1353: follows a carried file move started by a conversation move, polls until it ends
// and shows one toast with the result. A new move replaces the one being followed.
import { useCallback, useEffect, useState } from 'react'

import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { carriedFilesToast } from './files.ts'

import type { ConversationMoveFilesSummary } from '../../api/agent-types'

export const CARRIED_FILES_POLL_MS = 3_000
export const CARRIED_FILES_MAX_MS = 10 * 60_000

export type CarriedFilesWatch = {
  sessionId: string
  teamId: string
  targetName: string
  move: ConversationMoveFilesSummary
}

type PollOptions = { intervalMs?: number; maxMs?: number }

export function useCarriedFilesStatus(options: PollOptions = {}): {
  start: (watch: CarriedFilesWatch) => void
} {
  const intervalMs = options.intervalMs ?? CARRIED_FILES_POLL_MS
  const maxMs = options.maxMs ?? CARRIED_FILES_MAX_MS
  const [watch, setWatch] = useState<CarriedFilesWatch | null>(null)

  const start = useCallback((next: CarriedFilesWatch) => setWatch(next), [])

  const retry = useCallback(async (info: CarriedFilesWatch) => {
    try {
      const view = await api.agentRetryConversationMoveFiles(info.sessionId, info.teamId)

      setWatch({ ...info, move: view })
    } catch {
      toast.error(
        t(
          'The files could not be copied to {name}. The conversation already moved; its files stay on the previous computer.',
          { name: info.targetName },
        ),
      )
    }
  }, [])

  useEffect(() => {
    if (!watch) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const deadline = Date.now() + maxMs

    const show = (status: string, view: { count: number; delivered: number }) => {
      const shown = carriedFilesToast({ ...view, status }, { label: watch.targetName })

      if (!shown) return false
      const action = shown.retry
        ? { label: t('Try again'), onClick: () => void retry(watch) }
        : undefined

      if (shown.type === 'success') toast.success(shown.text)
      else toast.error(shown.text, undefined, action ? { action } : undefined)
      setWatch(null)

      return true
    }

    const tick = async () => {
      if (stopped) return
      let view: { status: string; count: number; delivered: number } | undefined

      try {
        view = await api.agentGetConversationMoveFiles(watch.sessionId, watch.teamId)
      } catch {
        view = undefined
      }
      if (stopped) return
      if (view && show(view.status, view)) return
      if (Date.now() >= deadline) {
        show('failed', { count: watch.move.count, delivered: 0 })

        return
      }
      timer = setTimeout(() => void tick(), intervalMs)
    }

    void tick()

    return () => {
      stopped = true
      if (timer) clearTimeout(timer)
    }
  }, [watch, intervalMs, maxMs, retry])

  return { start }
}

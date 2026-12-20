import { useEffect, useMemo, useRef } from 'react'

import { effortCommit } from '../../components/agent/panel/effortCommit'
import { ownsShortcut } from '../../components/agent/panel/modelSelectorParts'
import { toast, toastManager } from '../../components/ui/toast'
import { t } from '../../i18n'
import { isMac } from '../../lib/platform'

import { effortRows } from './effortRows'
import { useEffortShortcutsEnabled } from './effortShortcutPref'
import { effortStepDirection, steppedEffort } from './effortStep'

import type { SessionConfigOption } from '../../api/session-config-types'
import type { RefObject } from 'react'

/** Lowers or raises the active conversation's effort by one step from the keyboard. */
export function useEffortStepShortcut({
  enabled,
  chipRef,
  effort,
  blocked,
  select,
}: {
  enabled: boolean
  chipRef: RefObject<HTMLElement | null>
  effort: SessionConfigOption | undefined
  blocked: boolean
  select: (configId: string, value: string) => void
}) {
  const prefOn = useEffortShortcutsEnabled()
  const pendingRef = useRef<string | undefined>(undefined)
  const toastRef = useRef<string | undefined>(undefined)
  const commit = useMemo(() => effortCommit(), [])
  const latest = useRef({ chipRef, effort, blocked, select })

  useEffect(() => {
    latest.current = { chipRef, effort, blocked, select }
  })

  const effortId = effort?.id

  useEffect(() => {
    pendingRef.current = undefined
    commit.schedule(undefined)
  }, [effortId, commit])

  const currentLevel = effort ? effortRows(effort).find((row) => row.current)?.value : undefined

  useEffect(() => {
    if (pendingRef.current !== undefined && pendingRef.current === currentLevel)
      pendingRef.current = undefined
  }, [currentLevel])

  useEffect(() => () => commit.flush(), [commit])

  useEffect(() => {
    if (!enabled || !prefOn) return
    const onKeyDown = (event: KeyboardEvent) => {
      const direction = effortStepDirection(event, isMac)
      const chip = latest.current.chipRef.current

      if (direction === null || !chip?.isConnected || !ownsShortcut(chip)) return
      const current = latest.current

      if (current.blocked || !current.effort) return
      const next = steppedEffort(current.effort, pendingRef.current, direction)

      event.preventDefault()
      if (next === undefined) return
      pendingRef.current = next
      const configId = current.effort.id
      const row = effortRows(current.effort).find((candidate) => candidate.value === next)

      commit.schedule(() => {
        latest.current.select(configId, next)
      })
      if (toastRef.current !== undefined) toastManager.close(toastRef.current)
      toastRef.current = toast.info(
        t('Effort: {level}', { level: row?.label ?? next }),
        undefined,
        {
          timeoutMs: 1500,
        },
      )
    }

    window.addEventListener('keydown', onKeyDown)

    return () => window.removeEventListener('keydown', onKeyDown)
  }, [enabled, prefOn, commit])
}

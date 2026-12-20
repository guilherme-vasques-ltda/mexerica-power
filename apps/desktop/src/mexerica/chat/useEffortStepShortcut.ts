import { useEffect, useMemo, useRef } from 'react'

import { effortCommit } from '../../components/agent/panel/effortCommit.ts'
import { ownsShortcut } from '../../components/agent/panel/modelSelectorParts.ts'
import { toast, toastManager } from '../../components/ui/toast.ts'
import { t } from '../../i18n/index.ts'
import { isMac } from '../../lib/platform.ts'
import { announce } from '../a11y/announce.ts'

import { effortRows } from './effortRows.ts'
import { useEffortShortcutsEnabled } from './effortShortcutPref.ts'
import { effortStepDirection, steppedEffort } from './effortStep.ts'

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
    const notify = (message: string) => {
      announce(message)
      if (toastRef.current !== undefined) toastManager.close(toastRef.current)
      toastRef.current = toast.info(message, undefined, { timeoutMs: 1500 })
    }
    const onKeyDown = (event: KeyboardEvent) => {
      const direction = effortStepDirection(event, isMac)
      const chip = latest.current.chipRef.current

      if (direction === null || !chip?.isConnected || !ownsShortcut(chip)) return
      const current = latest.current

      if (current.blocked) return
      const effortOption = current.effort
      const rows = effortOption ? effortRows(effortOption) : []

      event.preventDefault()
      if (!effortOption || rows.length === 0) {
        notify(t('This model has no effort levels.'))

        return
      }
      const next = steppedEffort(effortOption, pendingRef.current, direction)

      if (next === undefined) {
        notify(
          direction === 1
            ? t('Effort is already at the highest level')
            : t('Effort is already at the lowest level'),
        )

        return
      }
      pendingRef.current = next
      const selectForPress = current.select
      const configId = effortOption.id
      const row = rows.find((candidate) => candidate.value === next)

      commit.schedule(() => {
        selectForPress(configId, next)
      })
      notify(t('Effort: {level}', { level: row?.label ?? next }))
    }

    window.addEventListener('keydown', onKeyDown)

    return () => window.removeEventListener('keydown', onKeyDown)
  }, [enabled, prefOn, commit])
}

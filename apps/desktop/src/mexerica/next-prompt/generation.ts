import { useEffect, useRef, useState } from 'react'

import { canSetNextPromptGeneration } from '../../../shared/mexerica/next-prompt'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { announce } from '../a11y/announce'

import { updateNextPromptGeneration } from './client'

import type { NextPromptCapability } from '../../../shared/mexerica/next-prompt'

export type NextPromptSession = { sessionId: string; teamId: string }

/**
 * The Task-wide generation switch. It only changes after the server confirms,
 * ignores a second click while a write is in flight, and keeps the old value
 * when the server refuses or is too old to answer.
 */
export function useNextPromptGeneration(
  session: NextPromptSession | undefined,
  capability: NextPromptCapability | undefined,
  write?: Parameters<typeof updateNextPromptGeneration>[2],
) {
  const [confirmed, setConfirmed] = useState<{
    capability?: NextPromptCapability
    sessionId?: string
    value: boolean
  } | null>(null)
  const [saving, setSaving] = useState(false)
  const inFlight = useRef(false)
  const live = useRef(session?.sessionId)

  useEffect(() => {
    live.current = session?.sessionId

    return () => {
      live.current = undefined
    }
  }, [session?.sessionId])

  const canManage = Boolean(session) && canSetNextPromptGeneration(capability)
  const current =
    confirmed?.capability === capability && confirmed?.sessionId === session?.sessionId
      ? confirmed?.value
      : undefined
  const enabled = current ?? capability?.generationEnabled ?? true

  async function setEnabled(next: boolean): Promise<boolean> {
    if (!session || !canManage || inFlight.current || next === enabled) return false
    const asked = session.sessionId

    inFlight.current = true
    setSaving(true)
    try {
      const result = await updateNextPromptGeneration(
        { ...session, nextPrompt: capability },
        next,
        write,
      )

      if (!result) throw new Error('Next-prompt generation is not available')
      if (live.current !== asked) return false
      setConfirmed({ capability, sessionId: asked, value: result.generationEnabled })
      announce(
        result.generationEnabled
          ? t('Suggestions turned on for this Task.')
          : t('Suggestions turned off for this Task.'),
      )

      return true
    } catch {
      if (live.current === asked)
        toast.error(t('Could not change suggestions for this Task. Try again.'))

      return false
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  return { canManage, enabled, saving, setEnabled }
}

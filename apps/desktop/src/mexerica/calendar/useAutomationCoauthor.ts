// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useRef, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'

import { applyAutomationSuggestion, editedSuggestionFields } from './automationCoauthor'

import type { AutomationSuggestion } from '../../../shared/mexerica/automation-draft'
import type { SuggestedField } from './automationCoauthor'
import type { NewAutomationDraft } from './newAutomation'

type ScheduleSuggestion = Pick<AutomationSuggestion, 'hour' | 'minute' | 'days'>

function uneditedSchedule(
  { hour, minute, days }: ScheduleSuggestion,
  edited: ReadonlySet<SuggestedField>,
): ScheduleSuggestion {
  return {
    ...(!edited.has('time') && { hour, minute }),
    ...(!edited.has('days') && { days }),
  }
}

export function useAutomationCoauthor(
  teamId: string,
  draft: NewAutomationDraft,
  update: (next: NewAutomationDraft) => void,
) {
  const [goal, setGoal] = useState('')
  const [writing, setWriting] = useState(false)
  const [suggested, setSuggested] = useState<SuggestedField[]>([])
  const [schedule, setSchedule] = useState<ScheduleSuggestion>()
  const pending = useRef<symbol | undefined>(undefined)
  const edited = useRef(new Set<SuggestedField>())
  const latest = useRef(draft)

  useEffect(
    () => () => {
      pending.current = undefined
    },
    [],
  )
  const cancel = () => {
    pending.current = undefined
    setWriting(false)
  }
  const change = (patch: Partial<NewAutomationDraft>) => {
    if (
      (patch.sessionId !== undefined && patch.sessionId !== latest.current.sessionId) ||
      (patch.zone !== undefined && patch.zone !== latest.current.zone)
    ) {
      cancel()
      setSchedule(undefined)
    }
    const fields = editedSuggestionFields(latest.current, patch)

    for (const field of fields) edited.current.add(field)
    if (fields.length) {
      const touched = new Set(fields)

      setSuggested((prior) => prior.filter((field) => !touched.has(field)))
      setSchedule((prior) => prior && uneditedSchedule(prior, touched))
    }
    latest.current = { ...latest.current, ...patch }
    update(latest.current)
  }
  const ask = async () => {
    const wanted = goal.trim()
    const { sessionId, expression, zone } = latest.current

    if (!wanted || !sessionId || pending.current) return
    const request = Symbol('suggestion')

    pending.current = request
    setWriting(true)
    setSchedule(undefined)
    try {
      const suggestion = await window.api.mexericaSuggestAutomationDraft({
        teamId,
        sessionId,
        goal: wanted,
        expression,
        zone,
        locale,
      })

      if (pending.current !== request) return
      const { name, instructions } = suggestion
      const result = applyAutomationSuggestion(
        latest.current,
        { name, instructions },
        edited.current,
      )

      setSchedule(uneditedSchedule(suggestion, edited.current))

      latest.current = result.next
      update(result.next)
      setSuggested((prior) => Array.from(new Set([...prior, ...result.filled])))
    } catch (error) {
      if (pending.current === request)
        toast.apiError(t('Could not use this suggestion'), error, {
          fallback: t('Check your connection and try again.'),
        })
    } finally {
      if (pending.current === request) cancel()
    }
  }

  const applySchedule = () => {
    if (!schedule) return
    const result = applyAutomationSuggestion(latest.current, schedule, edited.current)

    latest.current = result.next
    update(result.next)
    setSuggested((prior) => Array.from(new Set([...prior, ...result.filled])))
    setSchedule(undefined)
  }
  const preview = schedule && applyAutomationSuggestion(draft, schedule, new Set()).next

  return {
    goal,
    setGoal: (text: string) => {
      cancel()
      setSchedule(undefined)
      setGoal(text)
    },
    writing,
    suggested,
    preview: preview?.expression !== draft.expression ? preview : undefined,
    applySchedule,
    change,
    ask,
    cancel,
  }
}

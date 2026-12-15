import { useEffect, useRef, useState } from 'react'

import { api } from '../../../api'
import { nextOccurrencesAfter } from '../../../views/triggers/calendar/occurrences'

import type { AgentTrigger, UpdateAgentTriggerInput } from '../../../api/agent-trigger-types'

/** A conversation's Triggers, refreshed every 30 seconds, and a switch that applies at once. */
export function useTriggers(teamId: string, sessionId: string) {
  const [triggers, setTriggers] = useState<AgentTrigger[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState(false)
  const [pending, setPending] = useState<Set<string>>(new Set())
  const scope = useRef({ active: false })
  const revision = useRef(0)
  const updating = useRef(new Set<string>())

  useEffect(() => {
    const current = { active: true }

    scope.current = current
    let timer: ReturnType<typeof setTimeout>

    async function refresh() {
      const requestedRevision = revision.current

      try {
        const rows = await api.agentListTriggers(teamId, sessionId)

        if (
          current.active &&
          requestedRevision === revision.current &&
          updating.current.size === 0
        ) {
          setTriggers(rows)
          setLoaded(true)
          setError(false)
        }
      } catch {
        if (current.active && requestedRevision === revision.current && updating.current.size === 0)
          setError(true)
      } finally {
        if (current.active) timer = setTimeout(() => void refresh(), 30_000)
      }
    }
    void refresh()

    return () => {
      current.active = false
      clearTimeout(timer)
    }
  }, [teamId, sessionId])

  async function update(trigger: AgentTrigger, patch: UpdateAgentTriggerInput) {
    const requestedScope = scope.current

    if (updating.current.has(trigger.id)) return
    revision.current++
    updating.current.add(trigger.id)
    setPending(new Set(updating.current))
    try {
      const updated = await api.agentUpdateTrigger(trigger.id, patch, teamId)

      if (
        (patch.overlapPolicy !== undefined && updated.overlapPolicy !== patch.overlapPolicy) ||
        (patch.readOnly !== undefined && updated.readOnly !== patch.readOnly)
      )
        throw new Error('The trigger API did not confirm the execution policy')
      if (requestedScope.active) {
        setTriggers((current) =>
          current.map((row) =>
            row.id === trigger.id
              ? {
                  ...row,
                  overlapPolicy: updated.overlapPolicy ?? row.overlapPolicy,
                  readOnly: updated.readOnly ?? row.readOnly,
                  ...(patch.enabled === undefined
                    ? {}
                    : {
                        enabled: updated.enabled,
                        executionAuthorizationError: updated.executionAuthorizationError,
                        nextRunAt:
                          updated.enabled && row.triggerType === 'cron'
                            ? nextOccurrencesAfter(
                                row.cronExpression ?? '',
                                new Date(),
                                1,
                                row.timeZone,
                              )[0]?.toISOString()
                            : null,
                      }),
                }
              : row,
          ),
        )
        setError(false)
      }
    } catch {
      if (requestedScope.active) setError(true)
    } finally {
      revision.current++
      updating.current.delete(trigger.id)
      if (requestedScope.active) setPending(new Set(updating.current))
    }
  }

  return { triggers, loaded, error, pending, update }
}

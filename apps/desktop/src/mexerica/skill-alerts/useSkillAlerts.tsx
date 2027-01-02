// Skills in use that the check no longer passes: the mark on the Skills list and the skill's pane.
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { SkillAlertSection } from './SkillAlertSection'

import type { SkillAlert, SkillDecision } from '../../../shared/mexerica/skill-alerts.ts'
import type { SkillScope, TeamSkillSummary } from '../../api'
import type { Column } from '../../components/Table'

function markText({ stopped, decision }: SkillAlert): string | null {
  if (stopped || decision === 'stop') return t('Stopped|skill')

  return decision === 'keep' ? null : t('Needs your decision')
}

/** `list` is the loaded list: a new one means that a skill may have been fixed or deleted. */
export function useSkillAlerts(teamId: string, scope: SkillScope, list: unknown) {
  const client = useQueryClient()
  const queryKey = ['team', teamId, 'mexerica-skill-alerts', scope] as const
  const { data } = useQuery({
    queryKey,
    queryFn: () => window.api.mexericaSkillAlerts(teamId, scope),
    retry: false,
  })

  useEffect(() => {
    void client.invalidateQueries({ queryKey: ['team', teamId, 'mexerica-skill-alerts'] })
  }, [client, teamId, list])
  const byName = new Map(data?.alerts.map((alert) => [alert.name, alert]))
  const decide = async (alert: SkillAlert, decision: SkillDecision) => {
    try {
      await window.api.mexericaSkillAlertDecide(teamId, scope, alert.name, alert.digest, decision)
    } catch (err) {
      toast.apiError(t('Could not save'), err)
    }
    await client.invalidateQueries({ queryKey })
  }

  return {
    columns: (columns: Column<TeamSkillSummary>[]) =>
      byName.size === 0
        ? columns
        : columns.map((column) =>
            column.key !== 'name'
              ? column
              : {
                  ...column,
                  render: (row: TeamSkillSummary) => {
                    const alert = byName.get(row.name)
                    const mark = alert && markText(alert)

                    return (
                      <>
                        {column.render(row)}
                        {mark && (
                          <span className="mt-1 inline-flex rounded-full bg-status-warning/10 px-1.5 py-0.5 text-[11px]">
                            {mark}
                          </span>
                        )}
                      </>
                    )
                  },
                },
          ),
    pane: (name: string) => {
      const alert = byName.get(name)

      return (
        alert && (
          <SkillAlertSection
            key={`${name}:${alert.digest}`}
            alert={alert}
            canDecide={data?.canDecide === true}
            onDecide={(decision) => decide(alert, decision)}
          />
        )
      )
    },
  }
}

import { useMutation, useQueryClient } from '@tanstack/react-query'

import { api } from '../../api'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { centerTeamKey } from './queries'

import type { useInstructionPolicy } from './queries'
import type { ContextChange, InstructionScope } from '../../types/instructions'

export function ContextSwitches({
  read,
  teamId,
  scope,
  admin,
}: {
  teamId: string
  scope: InstructionScope
  read: ReturnType<typeof useInstructionPolicy>
  admin: boolean
}) {
  const client = useQueryClient()
  const { queryKey } = read

  const write = useMutation({
    mutationFn: (change: ContextChange) => api.atlasContextPolicy(teamId, change),
    onSuccess: (policy, { field }) => {
      client.setQueryData(queryKey, policy)
      if (field === 'memory') void client.invalidateQueries({ queryKey: centerTeamKey(teamId) })
    },
    onError: (error) => toast.apiError(t('Couldn’t update the instruction'), error),
  })

  if (read.isError) return <p role="alert">{t('Check your connection and try again.')}</p>
  const policy = read.data

  if (!policy) return null
  const personal = scope === 'personal'
  const fields: ContextChange['field'][] = personal
    ? ['personalInstructions']
    : ['teamInstructions', 'memory']
  const labels = {
    teamInstructions: t('Team instructions'),
    memory: t('Memory'),
    personalInstructions: t('Personal instructions'),
  }

  return (
    <div className="mb-4 divide-y divide-line-control rounded-xl border border-line-control px-4">
      <p role="status" className="py-3 text-[12.5px] text-secondary">
        {!policy.teamInstructions
          ? t('Team and personal instructions are paused. Your choices are saved.')
          : t('Active instructions apply from the next turn.')}
      </p>
      {fields.map((field) => (
        <div key={field} className="flex items-center justify-between gap-4 py-3">
          <span className="text-sm text-main">{labels[field]}</span>
          <Switch
            label={labels[field]}
            checked={policy[field]}
            disabled={write.isPending || (personal ? !policy.teamInstructions : !admin)}
            onChange={(enabled) => write.mutate({ field, enabled })}
          />
        </div>
      ))}
    </div>
  )
}

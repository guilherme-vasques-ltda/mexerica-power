import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { decisionListQuery } from '../projects/decision-queries'
import { useCapability, useServerProjects } from '../projects/queries'

import type { DecisionLink } from '../../../shared/mexerica/project-decisions'
import type { MailScope } from './client'

export function FollowUpDecisionPicker({
  scope,
  current,
  onChange,
}: {
  scope: MailScope
  current?: DecisionLink
  onChange: (value: DecisionLink | undefined | null, incomplete: boolean) => void
}) {
  const enabled = useCapability(scope.teamId, 'decisions')
  const projects = useServerProjects(enabled ? scope.teamId : undefined)
  const [projectId, setProject] = useState(current?.projectId ?? '')
  const [selected, setSelected] = useState(current?.decisionId ?? '')
  const query = useQuery(
    decisionListQuery({ ...scope, projectId: enabled ? projectId : '' }),
    queryClient,
  )

  if (!enabled) return null

  return (
    <div className="space-y-1.5">
      <p className="text-[12px] font-medium">{t('Link a decision')}</p>
      <AppSelect
        ariaLabel={t('Project')}
        value={projectId || 'none'}
        options={[
          { value: 'none', label: t('None') },
          ...projects.map((project) => ({ value: project.id, label: project.name })),
        ]}
        onValueChange={(value) => {
          setProject(value === 'none' ? '' : value)
          setSelected('')
          onChange(value === 'none' ? null : undefined, value !== 'none')
        }}
      />
      {projectId && (
        <AppSelect
          ariaLabel={t('Decision')}
          value={selected}
          placeholder={t('Choose a decision')}
          options={(query.isFetching || query.isError ? [] : (query.data ?? [])).map((item) => ({
            value: item.id,
            label: item.current.decision?.subject ?? item.current.text,
          }))}
          onValueChange={(value) => {
            const found = query.data?.find((item) => item.id === value)

            if (!found) return
            setSelected(value)
            onChange({ projectId, decisionId: value, version: found.current.version }, false)
          }}
        />
      )}
    </div>
  )
}

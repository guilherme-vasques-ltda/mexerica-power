import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { decisionListQuery } from './decision-queries'
import { DecisionEditor } from './DecisionEditor'
import { DecisionSource } from './DecisionSource'
import { openDecisionSource } from './decision-navigation'
import { useCapability, useServerProjects } from './queries'

export function DecisionExplorer({
  teamId,
  userId,
  initialProject,
  initialDecision,
  initialVersion,
  subject,
  prepare,
  fixedProject,
  atSource = false,
}: {
  teamId: string
  userId: string
  initialProject?: string
  initialDecision?: string
  initialVersion?: number
  subject?: string
  prepare?: boolean
  fixedProject?: boolean
  atSource?: boolean
}) {
  const projects = useServerProjects(teamId)
  const writes = useCapability(teamId, 'decisionWrites')
  const [projectId, setProject] = useState(initialProject ?? '')
  const [decisionId, setDecision] = useState(initialDecision ?? '')
  const [reference, setReference] = useState(initialVersion)
  const [adding, setAdding] = useState(Boolean(prepare && !initialDecision))
  const scope = { teamId, userId, projectId }
  const project = projects.find((item) => item.id === projectId)
  const list = useQuery(decisionListQuery(scope), queryClient)
  const options = (list.isFetching || list.isError ? [] : (list.data ?? [])).map((row) => ({
    value: row.id,
    label: row.current.decision?.subject ?? row.current.text,
  }))
  const select = (id: string) => {
    setDecision(id)
    setReference(undefined)
  }

  return (
    <div className="space-y-2 text-[13px]">
      {!fixedProject && (
        <AppSelect
          value={projectId}
          ariaLabel={t('Project')}
          placeholder={t('Choose a project')}
          options={projects.map((item) => ({ value: item.id, label: item.name }))}
          onValueChange={(value) => {
            setProject(value)
            select('')
            setAdding(Boolean(prepare && !initialDecision))
          }}
        />
      )}
      {projectId && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <AppSelect
              value={decisionId}
              ariaLabel={t('Decision')}
              placeholder={t('Choose a decision')}
              options={options}
              // The list empties while it is read again, and the select then answers with no choice.
              onValueChange={(id) => {
                if (id) select(id)
              }}
            />
            {writes && project?.canEdit && (
              <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
                {t('New decision')}
              </Button>
            )}
          </div>
          {list.isError && (
            <div>
              <p>{t('Could not load decisions.')}</p>
              <Button size="sm" variant="ghost" onClick={() => void list.refetch()}>
                {t('Try again')}
              </Button>
            </div>
          )}
          {list.isSuccess && !list.isFetching && !options.length && (
            <p className="text-secondary">{t('Nothing saved yet.')}</p>
          )}
          {decisionId && (
            <DecisionSource
              key={`${projectId}:${decisionId}`}
              scope={scope}
              decisionId={decisionId}
              version={reference}
              prepare={prepare && decisionId === initialDecision}
              onOpenSource={
                atSource ? undefined : () => openDecisionSource(teamId, projectId, decisionId)
              }
            />
          )}
          {adding && writes && project?.canEdit && (
            <DecisionEditor
              scope={scope}
              initialSubject={subject}
              onClose={() => setAdding(false)}
              onSaved={select}
            />
          )}
        </>
      )}
    </div>
  )
}

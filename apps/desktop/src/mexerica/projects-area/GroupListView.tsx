// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Plus } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { createGroup } from '../projects/client'

import { Crumbs, NameDialog } from './dialogs'
import { GroupRow } from './parts'

import type { AreaGroupView } from './model'
import type { ServerProject } from '../projects/contract'

/** A project: the person's groups, then Loose when something sits in no group. */
export function GroupListView({
  teamId,
  project,
  views,
  onChanged,
  onNavigate,
}: {
  teamId: string
  project: ServerProject
  views: AreaGroupView[]
  onChanged: () => Promise<unknown>
  onNavigate: (filter: string) => void
}) {
  const [adding, setAdding] = useState(false)

  return (
    <div className="projects-page">
      <Crumbs project={project} onNavigate={onNavigate} />
      <header className="projects-head">
        <h1>{project.name}</h1>
        <Button variant="secondary" size="sm" onClick={() => setAdding(true)}>
          <Plus aria-hidden className="size-4" />
          {t('New group')}
        </Button>
      </header>
      <div className="projects-card">
        {views
          .filter((view) => view.id !== null || view.tasks.length > 0)
          .map((view) => (
            <GroupRow
              key={view.id ?? 'loose'}
              group={view}
              onOpen={() => onNavigate(`${project.id}/${view.id ?? 'loose'}`)}
            />
          ))}
      </div>
      {views.every((view) => view.tasks.length === 0) && (
        <p className="projects-empty">{t('No tasks in this project yet.')}</p>
      )}
      {adding && (
        <NameDialog
          title={t('New group')}
          initial=""
          onClose={() => setAdding(false)}
          onSave={(name) => createGroup(teamId, project.id, name).then(onChanged)}
        />
      )}
    </div>
  )
}

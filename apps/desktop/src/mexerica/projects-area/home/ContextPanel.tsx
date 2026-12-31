// What a project's Bot works with (MEP-1974): an overview, the wiki and the rules.
import { useQuery } from '@tanstack/react-query'
import { BookOpen, FileText, Settings2 } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { DecisionExplorer } from '../../projects/DecisionExplorer'
import { openProjectPage } from '../../projects/project-page'
import { ProjectNotes } from '../../projects/ProjectNotes'
import {
  projectNotesQuery,
  useCapability,
  useProjectNotesEnabled,
  useProjectRulesEnabled,
} from '../../projects/queries'
import { openDeliverablesPage } from '../deliverables/navigation'
import { useDeliverablesEnabled } from '../deliverables/queries'
import { openProjectWiki, useProjectWikiPagesEnabled } from '../wiki'

import { RulesPanel } from './RulesPanel'

import type { ServerProject } from '../../projects/contract'
import type { ContextTab } from './address'

const TABS: [ContextTab, () => string][] = [
  ['overview', () => t('Overview')],
  ['wiki', () => t('Wiki')],
  ['rules', () => t('Rules')],
]

/** The latest notes and decisions the overview shows. */
const LATEST = 4

type Props = {
  teamId: string
  project: ServerProject
  tab: ContextTab
  ruleId?: string
  onGo: (tab: ContextTab, ruleId?: string) => void
}

export function ContextPanel({ teamId, project, tab, ruleId, onGo }: Props) {
  const keepsRules = useProjectRulesEnabled(teamId)
  const [visited, setVisited] = useState(tab === 'wiki')

  if (!visited && tab === 'wiki') setVisited(true)
  const [rules, keepRules] = useState(tab === 'rules' ? { ruleId } : undefined)

  if (tab === 'rules' && (!rules || rules.ruleId !== ruleId)) keepRules({ ruleId })

  return (
    <>
      <div className="project-home-tools">
        <div className="projects-switch" role="group" aria-label={t('Context')}>
          {TABS.filter(([value]) => value !== 'rules' || keepsRules).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={tab === value}
              onClick={() =>
                onGo(value, value === 'rules' && tab !== 'rules' ? rules?.ruleId : undefined)
              }
            >
              {label()}
            </button>
          ))}
        </div>
      </div>
      <div className="project-home-scroll">
        {tab === 'overview' && (
          <Overview teamId={teamId} project={project} keepsRules={keepsRules} onGo={onGo} />
        )}
        {visited && (
          <div hidden={tab !== 'wiki'}>
            <Wiki teamId={teamId} projectId={project.id} />
          </div>
        )}
        {rules && keepsRules && (
          <div hidden={tab !== 'rules'}>
            <RulesPanel
              teamId={teamId}
              project={project}
              ruleId={rules.ruleId}
              onOpen={(id) => onGo('rules', id)}
            />
          </div>
        )}
      </div>
    </>
  )
}

function Overview({
  teamId,
  project,
  keepsRules,
  onGo,
}: Pick<Props, 'teamId' | 'project' | 'onGo'> & { keepsRules: boolean }) {
  const userId = useCurrentUser()?.id ?? ''
  const keepsNotes = useProjectNotesEnabled(teamId)
  const notes = useQuery(
    { ...projectNotesQuery(teamId, userId, project.id, 'active'), enabled: keepsNotes },
    queryClient,
  )
  const latest = (notes.isError ? [] : (notes.data ?? []))
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, LATEST)
  const rules = project.rules ?? []
  const active = rules.filter((rule) => rule.active && rule.state !== 'expired').length

  return (
    <div className="project-home-stack">
      {project.repos.length > 0 && (
        <section>
          <h3>{t('Repositories')}</h3>
          <ul className="project-home-repos">
            {project.repos.map((repo) => (
              <li key={repo.fullName}>
                <strong>{repo.fullName}</strong>
                <span>
                  {repo.useWithBots === false ? t('Linked, but not used by Bots') : repo.branch}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {project.instructions.trim() && (
        <section>
          <h3>{t('Project instructions')}</h3>
          <p className="project-home-text">{project.instructions.trim()}</p>
        </section>
      )}
      {keepsRules && (
        <section>
          <h3>{t('Rules')}</h3>
          <button type="button" className="project-home-link" onClick={() => onGo('rules')}>
            {t('{active} in force, {drafts} as drafts', {
              active,
              drafts: rules.filter((rule) => !rule.active).length,
            })}
          </button>
        </section>
      )}
      {notes.isError && (
        <div>
          <p className="project-home-note">{t('Could not load decisions.')}</p>
          <Button size="sm" variant="ghost" onClick={() => void notes.refetch()}>
            {t('Try again')}
          </Button>
        </div>
      )}
      {!notes.isError && latest.length > 0 && (
        <section>
          <h3>{t('Notes')}</h3>
          <ul className="project-home-notes">
            {latest.map((note) => (
              <li key={note.id}>
                <span>{note.kind === 'decision' ? t('Decision') : t('Note')}</span>
                {note.text}
              </li>
            ))}
          </ul>
          <button type="button" className="project-home-link" onClick={() => onGo('wiki')}>
            {t('Show all')}
          </button>
        </section>
      )}
      <div>
        <Button size="sm" variant="secondary" onClick={() => openProjectPage(teamId, project.id)}>
          <Settings2 aria-hidden className="size-3.5" />
          {t('Project settings')}
        </Button>
      </div>
    </div>
  )
}

/** What people keep about the project. It is theirs to read: the project's Bot does not get it. */
function Wiki({ teamId, projectId }: { teamId: string; projectId: string }) {
  const keepsWiki = useProjectWikiPagesEnabled(teamId)
  const keepsNotes = useProjectNotesEnabled(teamId)
  const keepsDocuments = useDeliverablesEnabled(teamId)
  const userId = useCurrentUser()?.id ?? ''
  const decisions = useCapability(teamId, 'decisions')

  return (
    <div className="project-home-stack">
      {keepsWiki && (
        <div>
          <Button size="sm" onClick={() => openProjectWiki(teamId, projectId)}>
            <BookOpen aria-hidden className="size-3.5" />
            {t('Open Wiki')}
          </Button>
        </div>
      )}
      {keepsNotes && (
        <p className="project-home-note">
          {t('The project’s Bot does not read these notes on its own.')}
        </p>
      )}
      {keepsDocuments && (
        <div>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => openDeliverablesPage(teamId, projectId)}
          >
            <FileText aria-hidden className="size-3.5" />
            {t('Deliverables')}
          </Button>
        </div>
      )}
      {decisions && userId && (
        <DecisionExplorer
          teamId={teamId}
          userId={userId}
          initialProject={projectId}
          fixedProject
          atSource
        />
      )}
      {keepsNotes ? (
        <ProjectNotes
          key={JSON.stringify([teamId, projectId])}
          teamId={teamId}
          projectId={projectId}
        />
      ) : (
        !keepsDocuments && <p className="project-home-note">{t('Nothing saved yet.')}</p>
      )}
    </div>
  )
}

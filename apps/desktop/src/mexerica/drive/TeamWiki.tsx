import { Tabs } from '@base-ui/react/tabs'
import { BookOpen, ChevronRight, FolderGit2, ListChecks, Plus, UsersRound } from 'lucide-react'
import { useState } from 'react'

import { PageMetaContext } from '../../app/pageMetaContext'
import { Button } from '../../components/ui/button'
import { useInstructions } from '../../hooks/useInstructions'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { t } from '../../i18n'
import { LoadFailed } from '../../views/settings/shared'
import { memoryTabTarget } from '../memory-center/settings-route'
import { useProjectManagementEnabled, useServerProjects } from '../projects/queries'
import { PROJECTS_SECTION } from '../settings/catalog'

import { CreateDocument } from './CreateDocument'
import { WikiList } from './WikiList'
import { DriveView } from './DriveView'
import { useDriveEnabled } from './useDriveEnabled'
import { WikiSuggestions } from './WikiSuggestions'

import type { AtlasTeam } from '../../types'

type Props = {
  team: AtlasTeam
  userId: string
  onSelect: (key: string) => void
  onOpenConversation: (id: string) => void
}

const tab =
  '-mb-px flex min-h-10 items-center gap-2 border-b-2 border-transparent font-medium text-secondary hover:text-main aria-selected:border-action-primary aria-selected:text-main'
const row =
  'flex w-full min-w-0 items-center gap-3 rounded-xl px-2 py-3 text-start hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus'

// Live team information has its own permissions. Never copy private or project data into a publication.
function TeamSources({ team, onSelect }: Pick<Props, 'team' | 'onSelect'>) {
  const { listing, loading, failed, refresh } = useInstructions(team.id)
  const projects = useServerProjects(team.id).filter((project) => project.visibility === 'team')
  const manage = useProjectManagementEnabled(team.id)
  const rules = listing?.team.filter((rule) => rule.enabled)

  return (
    <div className="space-y-5 pt-4">
      <button className={row} onClick={() => onSelect('workspace.general')}>
        <UsersRound aria-hidden className="size-5 text-status-success" />
        <span className="min-w-0 flex-1 truncate font-semibold">{team.name}</span>
        {t('Team settings')}
        <ChevronRight aria-hidden className="size-4 rtl:rotate-180" />
      </button>
      <section>
        <button className={row} onClick={() => onSelect(memoryTabTarget('team-instructions'))}>
          <ListChecks aria-hidden className="size-5 text-action-primary" />
          <span className="flex-1 font-semibold">{t('Team instructions')}</span>
          <ChevronRight aria-hidden className="size-4 rtl:rotate-180" />
        </button>
        {loading && <p>{t('Loading…')}</p>}
        {failed ? (
          <LoadFailed message={t('Couldn’t load instructions.')} onRetry={refresh} />
        ) : (
          rules?.map((rule) => (
            <details className="ms-10 border-b border-line-control py-2" key={rule.id}>
              <summary className="cursor-pointer break-words">{rule.title}</summary>
              <p className="mt-2 whitespace-pre-wrap break-words text-secondary">{rule.content}</p>
            </details>
          ))
        )}
      </section>
      {projects.length > 0 && (
        <section>
          <button className={row} disabled={!manage} onClick={() => onSelect(PROJECTS_SECTION)}>
            <FolderGit2 aria-hidden className="size-5 text-status-success" />
            <span className="flex-1 font-semibold">{t('Projects')}</span>
            {manage && <ChevronRight aria-hidden className="size-4 rtl:rotate-180" />}
          </button>
          {projects.map((project) => (
            <div key={project.id} className="ms-10 border-b border-line-control py-2">
              <p className="break-words">{project.name}</p>
              {project.instructions && (
                <p className="line-clamp-2 break-words text-secondary">{project.instructions}</p>
              )}
            </div>
          ))}
        </section>
      )}
    </div>
  )
}

/** Pages and their originals share the Drive editor and publication history. */
export function TeamWiki({ team, userId, onSelect, onOpenConversation }: Props) {
  const enabled = useDriveEnabled()
  const [page, setPage] = useState('pages')
  const [doc, setDoc] = useState('')
  const [creating, setCreating] = useState(false)
  const canWrite = team.role === 'ADMINISTRATOR' || team.role === 'EDITOR'

  if (!enabled) return <p className="p-6 text-secondary">{t('Drive is unavailable.')}</p>
  if (doc)
    return (
      <PageMetaContext value={null}>
        <DriveView
          teamId={team.id}
          userId={userId}
          page={page === 'pages' ? 'team.wiki' : 'team.documents'}
          documentId={doc}
          onOpenConversation={onOpenConversation}
          onNavigate={(route, id) => {
            setDoc(id ?? '')
            setPage(route === 'team.wiki' ? 'pages' : 'documents')
          }}
        />
      </PageMetaContext>
    )

  return (
    <div className="min-h-0 flex-1 overflow-y-auto text-[13px] text-main scrollbar-thin">
      <div className="mx-auto max-w-[760px] px-6 py-8">
        <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-action-primary/10 text-action-primary">
              <BookOpen aria-hidden className="size-6" />
            </span>
            <div className="min-w-0">
              <h1 className="text-xl font-semibold">{t('Team Wiki')}</h1>
              <p className="truncate text-secondary">{team.name}</p>
            </div>
          </div>
          {canWrite && (
            <Button size="sm" variant="primary" onClick={() => setCreating(true)}>
              <Plus aria-hidden className="size-4" />
              {t('New page')}
            </Button>
          )}
        </header>
        <Tabs.Root value={page} onValueChange={setPage}>
          <Tabs.List
            className="flex flex-wrap gap-x-6 border-b border-line-control"
            aria-label={t('Team Wiki')}
          >
            <Tabs.Tab className={tab} value="pages">
              {t('Pages')}
            </Tabs.Tab>
            <Tabs.Tab className={tab} value="documents">
              {t('Documents')}
            </Tabs.Tab>
            <Tabs.Tab className={tab} value="team">
              {t('Team')}
            </Tabs.Tab>
          </Tabs.List>
          <Tabs.Panel value="pages">
            <p className="pt-4 text-secondary">
              {t('Published pages your team can use as a reference.')}
            </p>
            <WikiSuggestions
              key={`${team.id}:${userId}:${team.role}`}
              teamId={team.id}
              userId={userId}
            />
            <WikiList wiki teamId={team.id} userId={userId} open={setDoc} />
          </Tabs.Panel>
          <Tabs.Panel value="documents">
            <WikiList wiki={false} teamId={team.id} userId={userId} open={setDoc} />
          </Tabs.Panel>
          <Tabs.Panel value="team">
            <TeamSources team={team} onSelect={onSelect} />
          </Tabs.Panel>
        </Tabs.Root>
        {creating && (
          <CreateDocument
            source={{ kind: 'blank' }}
            teamId={team.id}
            choices={{ bots: [], groups: [], users: [] }}
            folder=""
            target={{ scope: 'team' }}
            teamOnly
            onClose={() => setCreating(false)}
            onCreated={(next) => {
              setCreating(false)
              setPage('documents')
              setDoc(next.id)
              void queryClient.invalidateQueries({
                queryKey: [...queryKeys.team(team.id), 'drive', userId, 'list'],
              })
            }}
          />
        )}
      </div>
    </div>
  )
}

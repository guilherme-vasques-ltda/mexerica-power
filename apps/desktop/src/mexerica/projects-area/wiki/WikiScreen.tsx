// The project's Wiki as a book: index, reading sheet, map, changes, notes and first steps.
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import { isAccessError } from './errors'
import { useWikiScreen } from './useWikiScreen'
import { WikiBar } from './WikiBar'
import { WikiBlank } from './WikiBlank'
import { WikiBookHeader } from './WikiBookHeader'
import { WikiChanges } from './WikiChanges'
import { WikiFirst } from './WikiFirst'
import { WikiFrame } from './WikiFrame'
import { WikiMap } from './WikiMap'
import { WikiNotAvailable } from './WikiNotAvailable'
import { WikiNotes } from './WikiNotes'
import { WikiRead } from './WikiRead'
import { WikiScreenIndex } from './WikiScreenIndex'
import { WikiSkeleton } from './WikiSkeleton'

import type { ServerProject } from '../../projects/contract'
import type { ProjectChatHost } from '../home/Chat'
import type { AreaTask } from '../model'
import type { WikiPlace } from './address'
import type { TreeView } from './WikiTree'

export type ProjectWikiScreenProps = {
  teamId: string
  userId: string
  project: ServerProject
  place: WikiPlace
  tasks: AreaTask[]
  host?: ProjectChatHost
  onOpenConversation: (sessionId: string) => void
  onLeave: () => void
  onOpenSettings: () => void
  onOpenExistingWiki: () => void
  onAsk?: (prefix: string) => void
}
const noop = () => {}

export function ProjectWikiScreen({
  teamId,
  userId,
  project,
  place,
  tasks,
  host,
  onOpenConversation,
  onLeave,
  onOpenSettings,
  onOpenExistingWiki,
  onAsk,
}: ProjectWikiScreenProps) {
  const projectId = project.id
  const screen = useWikiScreen({ teamId, userId, projectId, place })
  const {
    docQuery,
    versionsQuery,
    wiki,
    versions,
    refresh,
    stop,
    mapPick,
    setMapPick,
    lastPageId,
    changesOnly,
    setChangesOnly,
    openPage,
    openHome,
    openNotes,
    openMap,
    openChanges,
    copyPage,
    copyPart,
    suggestionActions,
    editFor,
    startEdit,
  } = screen
  const headerAside = (
    <aside className="flex w-[272px] shrink-0 flex-col px-3 pt-1">
      <WikiBookHeader projectName={project.name} onBack={onLeave} />
    </aside>
  )
  const bar = (
    <WikiBar
      crumb={<span />}
      showActions={false}
      onMap={noop}
      onOpenChanges={noop}
      onOpenSettings={noop}
    />
  )

  if (docQuery.isPending) return <WikiSkeleton />
  if (docQuery.isError) {
    if (isAccessError(docQuery.error))
      return (
        <WikiFrame>
          <div className="flex min-h-0 flex-1">
            <WikiBlank
              title={t('You don’t have access to this Wiki.')}
              action={
                <Button size="sm" variant="secondary" onClick={onLeave}>
                  {t('Back to project')}
                </Button>
              }
            />
          </div>
        </WikiFrame>
      )

    return (
      <WikiFrame aside={headerAside}>
        {bar}
        <div className="flex min-h-0 flex-1 overflow-y-auto">
          <WikiBlank
            title={t('Could not load the Wiki.')}
            action={
              <Button
                size="sm"
                onClick={() => void docQuery.refetch()}
                disabled={docQuery.isFetching}
              >
                {t('Try again')}
              </Button>
            }
          />
        </div>
      </WikiFrame>
    )
  }
  if (!wiki) return <WikiSkeleton />
  const done = Math.max(0, wiki.progress?.done ?? 0)
  const currentPage =
    place.view === 'page' ? wiki.pages.find((item) => item.id === place.pageId) : undefined
  const ask = onAsk
    ? () =>
        onAsk(
          place.view === 'page' && currentPage
            ? t('About “{title}”: ', { title: currentPage.title })
            : '',
        )
    : undefined
  const indexView: TreeView = place.view === 'page' ? 'page' : place.view
  const index = (writingFrom?: number, view: TreeView = indexView) => (
    <WikiScreenIndex
      teamId={teamId}
      projectName={project.name}
      pages={wiki.pages}
      blocks={wiki.blocks}
      view={view}
      currentPageId={place.view === 'page' ? place.pageId : undefined}
      notesCount={screen.noteCount}
      updatedAt={wiki.updatedAt}
      closedRepos={wiki.closedRepos}
      writingFrom={writingFrom}
      onOpenPage={openPage}
      onOpenHome={openHome}
      onOpenNotes={openNotes}
      onOpenChanges={() => openChanges()}
      onBack={onLeave}
      onGithubBound={() => void docQuery.refetch()}
    />
  )
  const copyCurrent = currentPage ? () => copyPage(currentPage.id) : undefined

  if (wiki.revision === 0) {
    if (currentPage)
      return (
        <WikiFrame aside={index(undefined, 'page')}>
          <WikiRead
            teamId={teamId}
            projectId={projectId}
            projectName={project.name}
            view="page"
            page={currentPage}
            pages={wiki.pages}
            blocks={wiki.blocks}
            wiki={wiki}
            versions={versions}
            tasks={tasks}
            onOpenPage={openPage}
            onOpenMap={openMap}
            onOpenChanges={openChanges}
            onOpenSettings={onOpenSettings}
            onAsk={ask}
            onOpenConversation={onOpenConversation}
            onOpenNuphosLink={host?.onOpenNuphosLink}
            onCopyPage={copyCurrent}
            onCopyPart={copyPart}
          />
        </WikiFrame>
      )
    if (place.view === 'page')
      return <WikiNotAvailable aside={index(undefined, 'map')} bar={bar} onStart={openHome} />
    const writing = wiki.state !== 'failed' && (wiki.state === 'running' || wiki.pending)

    return (
      <WikiFirst
        wiki={wiki}
        project={project}
        aside={writing ? index(done) : headerAside}
        bar={bar}
        waitingComputer={screen.waitingComputer}
        stopping={stop.isPending}
        refreshing={refresh.isPending}
        onRefresh={() => refresh.mutate()}
        onStop={() => stop.mutate()}
        onOpenPage={openPage}
      />
    )
  }
  if (place.view === 'page' && !currentPage)
    return <WikiNotAvailable aside={index(undefined, 'map')} bar={bar} onStart={openHome} />
  if (place.view === 'map')
    return (
      <WikiFrame>
        <WikiMap
          pages={wiki.pages}
          pick={mapPick ?? lastPageId}
          onPick={setMapPick}
          onOpenPage={openPage}
          onMap={() => openMap()}
          onOpenChanges={openChanges}
          onOpenSettings={onOpenSettings}
          onAsk={ask}
        />
      </WikiFrame>
    )
  if (place.view === 'changes')
    return (
      <WikiFrame aside={index(undefined, 'changes')}>
        <WikiChanges
          teamId={teamId}
          userId={userId}
          projectId={projectId}
          pages={wiki.pages}
          wiki={wiki}
          versions={versions}
          versionsFailed={versionsQuery.isError}
          versionsPending={versionsQuery.isPending}
          onRetryVersions={() => void versionsQuery.refetch()}
          onlyPageId={changesOnly}
          onClearFilter={() => setChangesOnly(undefined)}
          onOpenPage={openPage}
          onMap={() => openMap()}
          onOpenChanges={openChanges}
          onOpenSettings={onOpenSettings}
          onAsk={ask}
        />
      </WikiFrame>
    )
  if (place.view === 'notes')
    return (
      <WikiFrame aside={index(undefined, 'notes')}>
        <WikiNotes
          teamId={teamId}
          userId={userId}
          project={project}
          onOpenExistingWiki={onOpenExistingWiki}
          onMap={() => openMap()}
          onOpenChanges={openChanges}
          onOpenSettings={onOpenSettings}
          onAsk={ask}
        />
      </WikiFrame>
    )

  return (
    <WikiFrame aside={index(undefined, place.view === 'page' ? 'page' : 'home')}>
      <WikiRead
        teamId={teamId}
        projectId={projectId}
        projectName={project.name}
        summary={project.instructions.trim() || undefined}
        view={place.view === 'page' ? 'page' : 'home'}
        page={currentPage}
        pages={wiki.pages}
        blocks={wiki.blocks}
        wiki={wiki}
        versions={versions}
        tasks={tasks}
        editFor={editFor}
        suggestion={suggestionActions}
        onStartEdit={startEdit}
        onOpenPage={openPage}
        onOpenMap={openMap}
        onOpenChanges={openChanges}
        onOpenSettings={onOpenSettings}
        onAsk={ask}
        onOpenConversation={onOpenConversation}
        onOpenNuphosLink={host?.onOpenNuphosLink}
        onCopyPage={copyCurrent}
        onCopyPart={copyPart}
      />
    </WikiFrame>
  )
}

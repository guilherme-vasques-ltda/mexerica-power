// The book's index rail, with the first-writing guard that only lets finished pages open.
import { readingOrder } from './book'
import { WikiIndex } from './WikiIndex'

import type { WikiBlock, WikiPage } from '../../../../shared/mexerica/project-wiki.ts'
import type { TreeView } from './WikiTree'

export function WikiScreenIndex({
  teamId,
  projectName,
  pages,
  blocks,
  view,
  currentPageId,
  notesCount,
  updatedAt,
  closedRepos,
  writingFrom,
  onOpenPage,
  onOpenHome,
  onOpenNotes,
  onOpenChanges,
  onBack,
  onGithubBound,
}: {
  teamId: string
  projectName: string
  pages: WikiPage[]
  blocks: WikiBlock[]
  view: TreeView
  currentPageId?: string
  notesCount: number
  updatedAt?: string
  closedRepos: string[]
  writingFrom?: number
  onOpenPage: (pageId: string) => void
  onOpenHome: () => void
  onOpenNotes: () => void
  onOpenChanges: () => void
  onBack: () => void
  onGithubBound: () => void
}) {
  const flat = readingOrder(pages)

  return (
    <aside className="flex min-h-0 w-[272px] shrink-0 flex-col">
      <WikiIndex
        teamId={teamId}
        projectName={projectName}
        pages={pages}
        blocks={blocks}
        view={writingFrom === undefined ? view : 'map'}
        currentPageId={currentPageId}
        notesCount={notesCount}
        updatedAt={updatedAt}
        closedRepos={closedRepos}
        writingFrom={writingFrom}
        onOpenPage={(pageId) => {
          if (writingFrom !== undefined) {
            const at = flat.findIndex((entry) => entry.page.id === pageId)

            if (at < 0 || at >= writingFrom) return
          }
          onOpenPage(pageId)
        }}
        onOpenHome={onOpenHome}
        onOpenNotes={onOpenNotes}
        onOpenChanges={onOpenChanges}
        onBack={onBack}
        onGithubBound={onGithubBound}
      />
    </aside>
  )
}

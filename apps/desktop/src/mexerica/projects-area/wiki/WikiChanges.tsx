// "What changed": updates in order, each one's changes, and undo/redo.
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'
import { memberDisplayName, useTeamMembers } from '../../../lib/bindingAccess'
import { queryClient } from '../../../lib/query/client'

import { partLabel } from './book-text'
import { undoWikiVersion } from './client'
import { wikiKeys } from './queries'
import { formatMoment } from './when'
import { WikiBar } from './WikiBar'
import { WikiChangeRow } from './WikiChangeRow'

import type {
  WikiAnswer,
  WikiPage,
  WikiPart,
  WikiVersions,
} from '../../../../shared/mexerica/project-wiki.ts'

const capitalize = (text: string) => (text ? text[0].toUpperCase() + text.slice(1) : text)

type Notice = {
  showAt: number
  redo: boolean
  undone: WikiPart[]
  notUndone: WikiPart[]
}

export function WikiChanges({
  teamId,
  userId,
  projectId,
  pages,
  wiki,
  versions,
  versionsFailed,
  versionsPending,
  onRetryVersions,
  onlyPageId,
  onClearFilter,
  onOpenPage,
  onMap,
  onOpenChanges,
  onOpenSettings,
  onAsk,
}: {
  teamId: string
  userId: string
  projectId: string
  pages: WikiPage[]
  wiki: WikiAnswer
  versions?: WikiVersions
  versionsFailed?: boolean
  versionsPending?: boolean
  onRetryVersions: () => void
  onlyPageId?: string
  onClearFilter: () => void
  onOpenPage: (pageId: string) => void
  onMap: () => void
  onOpenChanges: (pageId?: string) => void
  onOpenSettings: () => void
  onAsk?: () => void
}) {
  const members = useTeamMembers(teamId)
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [notice, setNotice] = useState<Notice>()
  const onlyPage = onlyPageId ? pages.find((page) => page.id === onlyPageId) : undefined
  const items = [...(versions?.items ?? [])].toSorted((a, b) => b.revision - a.revision)
  const undo = useMutation(
    {
      mutationFn: (input: { target: number; showAt: number; redo: boolean }) =>
        undoWikiVersion(teamId, projectId, input.target, wiki.revision),
      onSuccess: (answer, input) => {
        const { undo: result, ...next } = answer

        setNotice({
          showAt: input.showAt,
          redo: input.redo,
          undone: result.undone,
          notUndone: result.notUndone,
        })
        queryClient.setQueryData(wikiKeys.doc(teamId, userId, projectId), next)
        void queryClient.invalidateQueries({
          queryKey: wikiKeys.versions(teamId, userId, projectId),
        })
      },
      onError: (error: unknown) => {
        toast.apiError(t('Could not undo the update'), error)
        void queryClient.invalidateQueries({ queryKey: wikiKeys.all(teamId, userId, projectId) })
      },
    },
    queryClient,
  )
  const authorName = (author: string) => {
    const member = members.find((item) => item.id === author)

    return member ? memberDisplayName(member) : ''
  }
  const whyOf = (version: WikiVersions['items'][number]) => {
    if (version.created) return t('First writing')
    if (version.undoOf) return t('Undo of an earlier update')
    if (version.author === 'auto') return t('Automatic update')
    const name = authorName(version.author)

    return name ? t('Updated by {name}', { name }) : t('Updated by a former member')
  }
  const noticeText = (entry: Notice) => {
    const parts = entry.notUndone.map((part) => partLabel(part)).join(', ')

    if (parts) {
      return entry.redo
        ? t('Partly redone. These parts stayed as they were: {parts}', { parts })
        : t('Partly undone. These parts stayed as they were: {parts}', { parts })
    }

    return entry.redo
      ? t('Redone. The pages went back to their previous text.')
      : t('Undone. The pages went back to their previous text.')
  }

  return (
    <>
      <WikiBar
        crumb={<span>{t('What changed')}</span>}
        onAsk={onAsk}
        onMap={onMap}
        onOpenChanges={onOpenChanges}
        onOpenSettings={onOpenSettings}
      />
      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[720px] px-6 pt-3 pb-12">
          <h1
            tabIndex={-1}
            className="text-[22px] leading-[1.25] font-bold tracking-[-0.01em] text-primary"
          >
            {t('What changed')}
          </h1>
          <p className="mt-1 mb-5 text-[15px] leading-[1.5] text-secondary">
            {onlyPage ? (
              <>
                {t('Only in “{title}”. ', { title: onlyPage.title })}
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={onClearFilter}
                  className="h-auto p-0 text-[15px] leading-[1.5] font-normal text-link underline hover:bg-transparent"
                >
                  {t('See all')}
                </Button>
              </>
            ) : (
              t('Each update changes only the affected parts. The rest stays as it was.')
            )}
          </p>
          {versionsFailed && (
            <div>
              <p className="text-[13px] text-secondary">{t('Could not load what changed.')}</p>
              <Button size="sm" variant="secondary" onClick={onRetryVersions}>
                {t('Try again')}
              </Button>
            </div>
          )}
          {!versionsFailed && versionsPending && (
            <p className="text-[13px] text-secondary">{t('Loading…')}</p>
          )}
          {!versionsFailed &&
            items.map((version) => {
              const changes = version.changes.filter(
                (change) =>
                  pages.some((page) => page.id === change.page) &&
                  (!onlyPage || change.page === onlyPage.id),
              )

              if (changes.length === 0) return null
              const undoneBy = items.find((item) => item.undoOf === version.revision)
              const canToggle = undoneBy ? undoneBy.canUndo : version.canUndo
              const target = undoneBy ? undoneBy.revision : version.revision
              const pending = undo.isPending && undo.variables?.target === target

              return (
                <section
                  key={version.revision}
                  className="py-4 [&+section]:border-t [&+section]:border-line-control"
                >
                  <header className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <h2 className="text-[15px] leading-[1.3] font-semibold text-primary">
                        {capitalize(formatMoment(version.at))}
                      </h2>
                      <p className="text-[12.5px] text-secondary">{whyOf(version)}</p>
                    </div>
                    {wiki.canEdit && !version.created && canToggle && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={pending}
                        onClick={() =>
                          undo.mutate({
                            target,
                            showAt: version.revision,
                            redo: Boolean(undoneBy),
                          })
                        }
                      >
                        {undoneBy ? t('Redo') : t('Undo')}
                      </Button>
                    )}
                  </header>
                  {notice?.showAt === version.revision && (
                    <p role="status" className="mt-1.5 text-[12.5px] text-secondary">
                      {noticeText(notice)}
                    </p>
                  )}
                  {changes.map((change) => {
                    const key = `${version.revision}:${change.id}`

                    return (
                      <WikiChangeRow
                        key={key}
                        teamId={teamId}
                        userId={userId}
                        projectId={projectId}
                        revision={version.revision}
                        change={change}
                        open={expanded[key]}
                        onToggle={() =>
                          setExpanded((current) => ({ ...current, [key]: !current[key] }))
                        }
                        onOpenPage={onOpenPage}
                      />
                    )
                  })}
                </section>
              )
            })}
          {!versionsFailed &&
            !versionsPending &&
            items.every((version) =>
              version.changes.every(
                (change) =>
                  !pages.some((page) => page.id === change.page) ||
                  (onlyPage && change.page !== onlyPage.id),
              ),
            ) && (
              <p className="text-[12.5px] text-secondary">
                {onlyPage
                  ? t('This page has not changed since it was written.')
                  : t('The Wiki has not changed since it was written.')}
              </p>
            )}
        </div>
      </div>
    </>
  )
}

// The sub-issues of one issue, level by level, each opening in place.
import { useInfiniteQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { useUpdateIssue } from '../actions'
import { useBoard } from '../context'
import { Picker } from '../Picker'
import { childrenQuery } from '../queries'

import { StartDialog } from './StartDialog'
import { SubIssueRow } from './SubIssueRow'
import { useReorder } from './useReorder'

import type { Issue } from '../../../../shared/mexerica/project-issues/model'

export function SubIssueLevel({
  parentId,
  depth,
  onOpen,
  onOpenTask,
}: {
  parentId: string
  depth: number
  onOpen: (issueId: string) => void
  onOpenTask?: (sessionId: string) => void
}) {
  const { at, bots, expanded } = useBoard()
  const children = useInfiniteQuery(childrenQuery(at, parentId), queryClient)
  const reorder = useReorder(at, parentId)
  const { update } = useUpdateIssue(at)
  const [menu, setMenu] = useState<{ issue: Issue; anchor: Element; index: number }>()
  const [starting, setStarting] = useState<Issue>()
  const list = children.data?.pages.flatMap((page) => page.issues) ?? []

  if (!children.data)
    return (
      <p
        role="status"
        className="border-t border-line-control/60 px-3.5 py-2 text-[12.5px] text-tertiary"
      >
        {children.isError ? t('Could not load the sub-issues.') : t('Loading…')}
      </p>
    )
  const act = (value: string) => {
    if (!menu) return
    setMenu(undefined)
    if (value === 'up') void reorder(menu.issue.id, menu.index - 1)
    else if (value === 'down') void reorder(menu.issue.id, menu.index + 1)
    else if (value === 'start') setStarting(menu.issue)
    else update({ issue: menu.issue, changes: { parentId: null }, shown: { parentId: null } })
  }

  return (
    <>
      {list.map((issue, index) => (
        <div key={issue.id}>
          <SubIssueRow
            issue={issue}
            depth={depth}
            index={index}
            onOpen={onOpen}
            onMove={(id, to) => void reorder(id, to)}
            onMore={(row, anchor, place) => setMenu({ issue: row, anchor, index: place })}
          />
          {expanded.has(`page:${issue.id}`) && (
            <SubIssueLevel
              parentId={issue.id}
              depth={depth + 1}
              onOpen={onOpen}
              onOpenTask={onOpenTask}
            />
          )}
        </div>
      ))}
      {children.hasNextPage && (
        <Button
          variant="ghost"
          size="xs"
          disabled={children.isFetchingNextPage}
          onClick={() => void children.fetchNextPage()}
        >
          {t('Show more')}
        </Button>
      )}
      {menu && (
        <Picker
          anchor={menu.anchor}
          label={t('More actions for {id}', { id: menu.issue.identifier })}
          onClose={() => setMenu(undefined)}
          onPick={act}
          choices={[
            ...(menu.index > 0 ? [{ value: 'up', label: t('Move up') }] : []),
            ...(menu.index < list.length - 1 ? [{ value: 'down', label: t('Move down') }] : []),
            { value: 'start', label: t('Start Task') },
            { value: 'detach', label: t('Remove from the parent') },
          ]}
        />
      )}
      {starting && (
        <StartDialog
          at={at}
          faces={bots}
          issue={starting}
          onClose={() => setStarting(undefined)}
          onStarted={(sessionId) => {
            setStarting(undefined)
            onOpenTask?.(sessionId)
          }}
        />
      )}
    </>
  )
}

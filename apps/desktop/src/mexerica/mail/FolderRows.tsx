// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { ChevronDown, ChevronRight } from 'lucide-react'

import { t } from '../../i18n'

import { isCurrentFolder } from './folder-tree'

import type { FolderNode, Place } from './folder-tree'
import type { KeyboardEvent, ReactNode } from 'react'

export function NavItem({
  current,
  onClick,
  onKeyDown,
  icon,
  label,
  count,
  indent,
  expanded,
}: {
  current: boolean
  onClick: () => void
  onKeyDown?: (event: KeyboardEvent) => void
  icon?: ReactNode
  label: string
  count?: number
  indent?: boolean
  /** Set for a row that only opens and closes a branch. */
  expanded?: boolean
}) {
  return (
    <button
      type="button"
      aria-current={current ? 'page' : undefined}
      aria-expanded={expanded}
      onClick={onClick}
      onKeyDown={onKeyDown}
      className={clsx(
        'flex h-7 w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 text-start text-[13px] outline-none focus-visible:ring-1 focus-visible:ring-line-focus',
        indent && 'ps-6',
        current
          ? 'bg-state-selected font-medium text-primary'
          : 'text-secondary hover:bg-state-hover hover:text-primary',
      )}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate" dir="auto" title={label}>
        {label}
      </span>
      {Boolean(count) && <span className="text-[11px] tabular-nums text-tertiary">{count}</span>}
    </button>
  )
}

export function Branch({
  nodes,
  depth,
  nested,
  place,
  isOpen,
  onOpenChange,
  onFolder,
}: {
  nodes: FolderNode[]
  depth: number
  /** Some folder has another inside it, so every row keeps room for the arrow. */
  nested: boolean
  place: Place
  isOpen: (node: FolderNode) => boolean
  onOpenChange: (node: FolderNode, open: boolean) => void
  onFolder: (path: string) => void
}) {
  return nodes.map((node) => {
    const { folder } = node
    const parent = node.children.length > 0
    const open = parent && isOpen(node)
    const Arrow = open ? ChevronDown : ChevronRight
    const arrow = <Arrow className="h-3.5 w-3.5 shrink-0 rtl:-scale-x-100" aria-hidden />
    const onKeyDown = (event: KeyboardEvent) => {
      if (!parent || (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft')) return
      event.preventDefault()
      onOpenChange(node, event.key === 'ArrowRight')
    }

    return (
      <div key={node.key} className="space-y-0.5">
        <div
          className="flex items-center"
          style={{ paddingInlineStart: `${String(1 + depth * 0.75)}rem` }}
        >
          {nested &&
            (parent && folder ? (
              <button
                type="button"
                aria-expanded={open}
                aria-label={
                  open
                    ? t('Collapse {folder}', { folder: node.key })
                    : t('Expand {folder}', { folder: node.key })
                }
                onClick={() => onOpenChange(node, !open)}
                onKeyDown={onKeyDown}
                className="flex h-7 w-5 shrink-0 cursor-pointer items-center justify-center rounded-md text-tertiary outline-none hover:text-primary focus-visible:ring-1 focus-visible:ring-line-focus"
              >
                {arrow}
              </button>
            ) : (
              folder && <span className="w-5 shrink-0" />
            ))}
          {folder ? (
            <NavItem
              current={isCurrentFolder(place, folder)}
              onClick={() => onFolder(folder.path)}
              onKeyDown={onKeyDown}
              label={node.label}
              count={folder.unread}
            />
          ) : (
            <NavItem
              current={false}
              expanded={open}
              onClick={() => onOpenChange(node, !open)}
              onKeyDown={onKeyDown}
              icon={<span className="-ms-1 me-1 flex w-3 justify-center">{arrow}</span>}
              label={node.label}
            />
          )}
        </div>
        {open && (
          <Branch
            nodes={node.children}
            depth={depth + 1}
            nested={nested}
            place={place}
            isOpen={isOpen}
            onOpenChange={onOpenChange}
            onFolder={onFolder}
          />
        )}
      </div>
    )
  })
}

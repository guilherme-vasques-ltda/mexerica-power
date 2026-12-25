// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { ChevronDown, ChevronRight } from 'lucide-react'

import { IconButton } from '../../components/ui/icon-button'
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
  /** How deep under its account; the arrow of a branch fits in this space. */
  indent?: number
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
      style={
        indent === undefined
          ? undefined
          : { paddingInlineStart: `${String(1.5 + indent * 0.75)}rem` }
      }
      className={clsx(
        'flex h-7 w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 text-start text-[13px] outline-none focus-visible:ring-1 focus-visible:ring-line-focus',
        current
          ? 'bg-state-selected font-medium text-primary'
          : 'text-secondary hover:bg-state-hover hover:text-primary',
      )}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate rtl:text-right" dir="auto" title={label}>
        {label}
      </span>
      {Boolean(count) && <span className="text-[11px] tabular-nums text-tertiary">{count}</span>}
    </button>
  )
}

export function Branch({
  nodes,
  depth,
  place,
  isOpen,
  onOpenChange,
  onFolder,
}: {
  nodes: FolderNode[]
  depth: number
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
    const arrow = <Arrow className="h-3.5 w-3.5 shrink-0" aria-hidden />
    const beside = { insetInlineStart: `${String(depth * 0.75)}rem` }
    const onKeyDown = (event: KeyboardEvent) => {
      if (!parent || (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft')) return
      event.preventDefault()
      const rtl = getComputedStyle(event.currentTarget).direction === 'rtl'

      onOpenChange(node, event.key === (rtl ? 'ArrowLeft' : 'ArrowRight'))
    }

    return (
      <div key={node.key} className="space-y-0.5">
        <div className="relative">
          <NavItem
            current={folder !== undefined && isCurrentFolder(place, folder)}
            expanded={folder ? undefined : open}
            onClick={() => (folder ? onFolder(folder.path) : onOpenChange(node, !open))}
            onKeyDown={onKeyDown}
            label={node.label}
            count={folder?.unread}
            indent={depth}
          />
          {parent &&
            (folder ? (
              <IconButton
                size="sm"
                label={
                  open
                    ? t('Collapse {folder}', { folder: node.key })
                    : t('Expand {folder}', { folder: node.key })
                }
                aria-expanded={open}
                icon={arrow}
                onClick={() => onOpenChange(node, !open)}
                onKeyDown={onKeyDown}
                className="absolute top-0.5"
                style={beside}
              />
            ) : (
              <span
                className="pointer-events-none absolute top-0.5 flex size-6 items-center justify-center text-tertiary"
                style={beside}
              >
                {arrow}
              </span>
            ))}
        </div>
        {open && (
          <Branch
            nodes={node.children}
            depth={depth + 1}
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

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  FileText,
  Inbox,
  PenLine,
  Settings,
} from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { flatten, folderTree, holds, inCompactList, systemFolders } from './folder-tree'
import { folderLabel } from './format'
import { AccountDot } from './parts'

import type { MailAccount, MailFolder } from '../../../shared/mexerica/mail-contract'
import type { FolderNode } from './folder-tree'
import type { KeyboardEvent, ReactNode } from 'react'

export type Place =
  | { kind: 'all' }
  | { kind: 'drafts' }
  /** `folder: null` is the account's inbox. */
  | { kind: 'folder'; accountId: string; folder: string | null }

type Props = {
  accounts: MailAccount[]
  place: Place
  /** The folders of the account being read. */
  folders: MailFolder[]
  draftCount: number
  writing: boolean
  /** The short list: each account with its inbox, sent mail and spam. */
  compact: boolean
  onToggleCompact: () => void
  onPlace: (place: Place) => void
  onWrite: () => void
  onManage: () => void
}

const isCurrentFolder = (place: Place, folder: MailFolder) =>
  place.kind === 'folder' &&
  (place.folder === folder.path || (place.folder === null && folder.role === 'inbox'))

/** The folders of one account as they are listed: the system ones, then the person's own. */
function folderLists(account: MailAccount, folders: MailFolder[], compact: boolean) {
  const system = systemFolders(folders)

  return compact
    ? { system: system.filter(inCompactList), own: [] }
    : { system, own: folderTree(folders, account.provider === 'gmail') }
}

const toggleLabel = (compact: boolean) =>
  compact ? t('Show all folders') : t('Show fewer folders')

const toggleIcon = (compact: boolean) =>
  compact ? (
    <ChevronsUpDown className="h-3.5 w-3.5" aria-hidden />
  ) : (
    <ChevronsDownUp className="h-3.5 w-3.5" aria-hidden />
  )

function NavItem({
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

function Branch({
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
              icon={<span className="flex w-3 justify-center">{arrow}</span>}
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

export function MailNav({
  accounts,
  place,
  folders,
  draftCount,
  writing,
  compact,
  onToggleCompact,
  onPlace,
  onWrite,
  onManage,
}: Props) {
  /** Branches the person opened or closed; the others open only around the folder being read. */
  const [branches, setBranches] = useState<ReadonlyMap<string, boolean>>(new Map())
  const readingPath = place.kind === 'folder' ? (place.folder ?? '') : ''
  const current = place.kind === 'folder' ? folders.find((f) => isCurrentFolder(place, f)) : null
  // The short list leaves this out, so it gets its own line that leads back to the full one.
  let hidden: string | null = null

  if (compact && place.kind === 'drafts') hidden = t('Drafts|mail')
  else if (compact && current && !inCompactList(current)) hidden = folderLabel(current)

  return (
    <nav
      aria-label={t('Email folders')}
      className="hidden w-52 shrink-0 flex-col gap-3 bg-surface-panel p-3 @3xl/mail:flex"
    >
      <Button variant={writing ? 'secondary' : 'primary'} onClick={onWrite}>
        <PenLine className="h-3.5 w-3.5" aria-hidden />
        {t('New email')}
      </Button>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto">
        <div className="space-y-0.5">
          {accounts.length > 1 && (
            <NavItem
              current={place.kind === 'all'}
              onClick={() => onPlace({ kind: 'all' })}
              icon={<Inbox className="h-3.5 w-3.5" aria-hidden />}
              label={t('All accounts')}
            />
          )}
          {!compact && (
            <NavItem
              current={place.kind === 'drafts'}
              onClick={() => onPlace({ kind: 'drafts' })}
              icon={<FileText className="h-3.5 w-3.5" aria-hidden />}
              label={t('Drafts|mail')}
              count={draftCount}
            />
          )}
        </div>
        {accounts.map((account) => {
          const reading = place.kind === 'folder' && place.accountId === account.id
          const lists = reading ? folderLists(account, folders, compact) : null
          const open = (path: string) =>
            onPlace({ kind: 'folder', accountId: account.id, folder: path })
          const stateKey = (node: FolderNode) => `${account.id}\n${node.key}`

          return (
            <div key={account.id} className="space-y-0.5">
              <NavItem
                current={reading && !folders.length}
                onClick={() => onPlace({ kind: 'folder', accountId: account.id, folder: null })}
                icon={<AccountDot color={account.color} />}
                label={account.address}
              />
              {account.status === 'reconnect' && (
                <Button size="xs" variant="ghost" className="ms-4" onClick={onManage}>
                  <span className="text-status-warning">{t('Reconnect')}</span>
                </Button>
              )}
              {lists?.system.map((folder) => (
                <NavItem
                  key={folder.path}
                  indent
                  current={isCurrentFolder(place, folder)}
                  onClick={() => open(folder.path)}
                  label={folderLabel(folder)}
                  count={folder.unread}
                />
              ))}
              {lists && (
                <Branch
                  nodes={lists.own}
                  depth={0}
                  nested={lists.own.some((node) => node.children.length > 0)}
                  place={place}
                  isOpen={(node) => branches.get(stateKey(node)) ?? holds(node, readingPath)}
                  onOpenChange={(node, next) =>
                    setBranches(new Map(branches).set(stateKey(node), next))
                  }
                  onFolder={open}
                />
              )}
            </div>
          )
        })}
      </div>
      {hidden && <NavItem current onClick={onToggleCompact} label={hidden} />}
      <Button variant="ghost" size="sm" aria-expanded={!compact} onClick={onToggleCompact}>
        {toggleIcon(compact)}
        {toggleLabel(compact)}
      </Button>
      <Button variant="ghost" size="sm" onClick={onManage}>
        <Settings className="h-3.5 w-3.5" aria-hidden />
        {t('Accounts')}
      </Button>
    </nav>
  )
}

/** The same places for a window too narrow for the column. */
export function MailPlaceSelect({
  accounts,
  place,
  folders,
  compact,
  onToggleCompact,
  onPlace,
  onWrite,
  onManage,
}: Omit<Props, 'draftCount' | 'writing'>) {
  const option = (value: Place, label: string) => ({ value: JSON.stringify(value), label })
  const listed = (account: MailAccount) => {
    const { system, own } = folderLists(account, folders, compact)
    const shown = [...system, ...flatten(own).flatMap((node) => node.folder ?? [])]
    // The folder being read stays in the list, even when the short one leaves it out.
    const reading = folders.find((folder) => isCurrentFolder(place, folder))

    return reading && !shown.includes(reading) ? [...shown, reading] : shown
  }
  const options = [
    ...(accounts.length > 1 ? [option({ kind: 'all' }, t('All accounts'))] : []),
    ...(!compact || place.kind === 'drafts' ? [option({ kind: 'drafts' }, t('Drafts|mail'))] : []),
    ...accounts.flatMap((account) => [
      option({ kind: 'folder', accountId: account.id, folder: null }, account.address),
      ...(place.kind === 'folder' && place.accountId === account.id
        ? listed(account).map((folder) =>
            option(
              { kind: 'folder', accountId: account.id, folder: folder.path },
              `${account.address} · ${folderLabel(folder)}`,
            ),
          )
        : []),
    ]),
  ]

  return (
    <div className="flex items-center gap-2 pt-3 pl-3 pr-[var(--dock-toggle-pad)] @3xl/mail:hidden">
      <AppSelect
        size="sm"
        className="min-w-0 flex-1"
        triggerClassName="w-full"
        ariaLabel={t('Email folders')}
        value={JSON.stringify(place)}
        options={options}
        onValueChange={(value) => onPlace(JSON.parse(value) as Place)}
      />
      <IconButton
        label={toggleLabel(compact)}
        aria-expanded={!compact}
        icon={toggleIcon(compact)}
        onClick={onToggleCompact}
      />
      <Button size="sm" variant="ghost" onClick={onManage}>
        {t('Accounts')}
      </Button>
      <Button size="sm" onClick={onWrite}>
        {t('New email')}
      </Button>
    </div>
  )
}

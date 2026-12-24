// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ChevronsDownUp, ChevronsUpDown, FileText, Inbox, PenLine, Settings } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import {
  flatten,
  folderTree,
  holds,
  inCompactList,
  isCurrentFolder,
  systemFolders,
} from './folder-tree'
import { Branch, NavItem } from './FolderRows'
import { folderLabel } from './format'
import { AccountDot } from './parts'

import type { MailAccount, MailFolder } from '../../../shared/mexerica/mail-contract'
import type { FolderNode, Place } from './folder-tree'

export type { Place } from './folder-tree'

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
    <ChevronsUpDown className="h-3.5 w-3.5 shrink-0" aria-hidden />
  ) : (
    <ChevronsDownUp className="h-3.5 w-3.5 shrink-0" aria-hidden />
  )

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

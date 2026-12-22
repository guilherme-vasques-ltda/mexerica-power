// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { FileText, Inbox, PenLine, Settings } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { folderLabel } from './format'
import { FOLDER_ORDER } from './model'
import { AccountDot } from './parts'

import type { MailAccount, MailFolder } from '../../../shared/mexerica/mail-contract'
import type { ReactNode } from 'react'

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
  onPlace: (place: Place) => void
  onWrite: () => void
  onManage: () => void
}

const sorted = (folders: MailFolder[]) =>
  [...folders].sort((a, b) => FOLDER_ORDER.indexOf(a.role) - FOLDER_ORDER.indexOf(b.role))

const isCurrentFolder = (place: Place, folder: MailFolder) =>
  place.kind === 'folder' &&
  (place.folder === folder.path || (place.folder === null && folder.role === 'inbox'))

function NavItem({
  current,
  onClick,
  icon,
  label,
  count,
  indent,
}: {
  current: boolean
  onClick: () => void
  icon?: ReactNode
  label: string
  count?: number
  indent?: boolean
}) {
  return (
    <button
      type="button"
      aria-current={current ? 'page' : undefined}
      onClick={onClick}
      className={clsx(
        'flex h-7 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-start text-[13px] outline-none focus-visible:ring-1 focus-visible:ring-line-focus',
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

export function MailNav({
  accounts,
  place,
  folders,
  draftCount,
  writing,
  onPlace,
  onWrite,
  onManage,
}: Props) {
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
          <NavItem
            current={place.kind === 'drafts'}
            onClick={() => onPlace({ kind: 'drafts' })}
            icon={<FileText className="h-3.5 w-3.5" aria-hidden />}
            label={t('Drafts|mail')}
            count={draftCount}
          />
        </div>
        {accounts.map((account) => {
          const current = place.kind === 'folder' && place.accountId === account.id

          return (
            <div key={account.id} className="space-y-0.5">
              <NavItem
                current={current && !folders.length}
                onClick={() => onPlace({ kind: 'folder', accountId: account.id, folder: null })}
                icon={<AccountDot color={account.color} />}
                label={account.address}
              />
              {account.status === 'reconnect' && (
                <Button size="xs" variant="ghost" className="ms-4" onClick={onManage}>
                  <span className="text-status-warning">{t('Reconnect')}</span>
                </Button>
              )}
              {current &&
                sorted(folders).map((folder) => (
                  <NavItem
                    key={folder.path}
                    indent
                    current={isCurrentFolder(place, folder)}
                    onClick={() =>
                      onPlace({ kind: 'folder', accountId: account.id, folder: folder.path })
                    }
                    label={folderLabel(folder)}
                    count={folder.unread}
                  />
                ))}
            </div>
          )
        })}
      </div>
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
  onPlace,
  onWrite,
  onManage,
}: Omit<Props, 'draftCount' | 'writing'>) {
  const option = (value: Place, label: string) => ({ value: JSON.stringify(value), label })
  const options = [
    ...(accounts.length > 1 ? [option({ kind: 'all' }, t('All accounts'))] : []),
    option({ kind: 'drafts' }, t('Drafts|mail')),
    ...accounts.flatMap((account) => [
      option({ kind: 'folder', accountId: account.id, folder: null }, account.address),
      ...(place.kind === 'folder' && place.accountId === account.id
        ? sorted(folders).map((folder) =>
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
      <Button size="sm" variant="ghost" onClick={onManage}>
        {t('Accounts')}
      </Button>
      <Button size="sm" onClick={onWrite}>
        {t('New email')}
      </Button>
    </div>
  )
}

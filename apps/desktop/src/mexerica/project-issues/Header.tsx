import { ArrowLeft, CircleAlert, CircleHelp, Columns3, Link, List, Plus } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import type { View } from './model'
import type { ReactNode } from 'react'

export function Header({
  projectName,
  onBack,
  children,
}: {
  projectName?: string
  onBack?: () => void
  children?: ReactNode
}) {
  return (
    <header className="flex min-h-[52px] shrink-0 items-center gap-1.5 border-b border-line-control pe-3.5 ps-2.5">
      {onBack && (
        <IconButton
          label={t('Back to the project')}
          icon={<ArrowLeft className="rtl:rotate-180" aria-hidden />}
          onClick={onBack}
        />
      )}
      <h1 className="whitespace-nowrap ps-1 text-[15px] font-semibold text-main">{t('Issues')}</h1>
      {projectName && (
        <span className="min-w-0 truncate text-[13px] text-secondary" dir="auto">
          {projectName}
        </span>
      )}
      <span className="flex-1" />
      {children}
    </header>
  )
}

export function HeaderActions({
  linkName,
  linkState,
  failed,
  view,
  onSettings,
  onView,
  onKeys,
  onCreate,
}: {
  linkName: string
  linkState: string
  failed: boolean
  view: View
  onSettings: () => void
  onView: () => void
  onKeys: () => void
  onCreate?: () => void
}) {
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        aria-label={t('Linear in this project: {name}', { name: linkName })}
        onClick={onSettings}
        className={`min-w-0 gap-1.5 text-[12.5px] font-normal ${failed ? 'font-semibold text-status-danger' : ''}`}
      >
        {failed ? (
          <CircleAlert className="h-4 w-4 shrink-0" aria-hidden />
        ) : (
          <Link className="h-4 w-4 shrink-0" aria-hidden />
        )}
        <span className="truncate">
          {failed ? t('Could not update') : `${linkName} · ${linkState}`}
        </span>
      </Button>
      <IconButton
        label={view === 'list' ? t('View as board') : t('View as list')}
        shortcut="b"
        icon={view === 'list' ? <Columns3 aria-hidden /> : <List aria-hidden />}
        onClick={onView}
      />
      <IconButton
        label={t('Keyboard shortcuts')}
        icon={<CircleHelp aria-hidden />}
        onClick={onKeys}
      />
      {onCreate && (
        <Button size="sm" onClick={onCreate}>
          <Plus className="h-4 w-4" aria-hidden />
          {t('Create issue')}
        </Button>
      )}
    </>
  )
}

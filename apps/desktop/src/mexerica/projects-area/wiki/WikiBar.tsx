// The sheet's top bar: where the reader is, the map and the page's menu.
import { Clock, Ellipsis, Link2, MessageCircle, Settings, Waypoints } from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { IconButton } from '../../../components/ui/icon-button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../../components/ui/menu'
import { t } from '../../../i18n'

import type { ReactNode } from 'react'

export function WikiBar({
  crumb,
  showActions = true,
  isMap = false,
  currentPageId,
  onAsk,
  onMap,
  onOpenChanges,
  onCopyPage,
  onOpenSettings,
}: {
  crumb: ReactNode
  showActions?: boolean
  isMap?: boolean
  currentPageId?: string
  onAsk?: () => void
  onMap: () => void
  onOpenChanges: (pageId?: string) => void
  onCopyPage?: () => void
  onOpenSettings: () => void
}) {
  return (
    <header className="flex min-h-11 shrink-0 items-center gap-1 ps-5 pe-[var(--dock-toggle-pad,12px)]">
      <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden text-[12.5px] whitespace-nowrap text-secondary">
        {crumb}
      </div>
      {showActions && (
        <>
          {!isMap && onAsk && (
            <Button size="sm" variant="ghost" onClick={onAsk}>
              <MessageCircle aria-hidden className="size-4" />
              {t('Ask|wiki')}
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            aria-pressed={isMap}
            onClick={onMap}
            className="aria-pressed:bg-state-selected aria-pressed:text-primary"
          >
            <Waypoints aria-hidden className="size-4" />
            {t('Map')}
          </Button>
          <Menu>
            <MenuTrigger
              render={
                <IconButton label={t('More options')} size="md" icon={<Ellipsis aria-hidden />} />
              }
            />
            <MenuContent align="end" className="min-w-[240px]">
              {onCopyPage && (
                <MenuItem icon={<Link2 aria-hidden className="size-4" />} onClick={onCopyPage}>
                  {t('Copy page address')}
                </MenuItem>
              )}
              <MenuItem
                icon={<Clock aria-hidden className="size-4" />}
                onClick={() => onOpenChanges(currentPageId)}
              >
                {t('What changed')}
              </MenuItem>
              <MenuItem icon={<Settings aria-hidden className="size-4" />} onClick={onOpenSettings}>
                {t('Configure update')}
              </MenuItem>
            </MenuContent>
          </Menu>
        </>
      )}
    </header>
  )
}

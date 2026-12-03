// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  Archive,
  ChevronRight,
  CircleHelp,
  Monitor,
  Settings,
  SlidersHorizontal,
} from 'lucide-react'
import { useId, useRef } from 'react'

import { HelpMenuItems } from '../../components/sidebar/help-menu'
import { useHelpMenu } from '../../components/sidebar/useHelpMenu'
import { Kbd } from '../../components/ui/kbd'
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuSubmenu,
  MenuSubmenuTrigger,
  MenuTrigger,
} from '../../components/ui/menu'
import { StatusDot } from '../../components/ui/status-dot'
import { t } from '../../i18n'

import { RailButton } from './RailButton'

export type SettingsMenuProps = {
  onOpenMyPreferences?: () => void
  onOpenSettings?: () => void
  onOpenComputers?: () => void
  /** Opens the archived chats; left out while nothing is archived and the read did not fail. */
  onOpenArchive?: () => void
  onOpenShortcutsHelp?: () => void
}

/**
 * The rail's gear: My preferences, Team settings, Computers & runtimes (also in
 * the team menu), Archive, and Help with the items of the old help menu. The
 * dot that marked the help button for a ready update or unread news marks the gear.
 */
export function SettingsMenu({
  onOpenMyPreferences,
  onOpenSettings,
  onOpenComputers,
  onOpenArchive,
  onOpenShortcutsHelp,
}: SettingsMenuProps) {
  const help = useHelpMenu(onOpenShortcutsHelp)
  const dotId = useId()
  // The archived list opens as the menu closes; focus must not come back to the gear and close it.
  const openingArchive = useRef(false)
  const { update, changelog } = help
  const news = changelog.unread ? t("What's new") : null
  const dot = update ? t('Update ready — version {version}', { version: update.version }) : news
  const hasPages = Boolean(
    onOpenMyPreferences ?? onOpenSettings ?? onOpenComputers ?? onOpenArchive,
  )
  const hasHelp = Boolean(
    update || changelog.entries.length || onOpenShortcutsHelp || import.meta.env.DEV,
  )

  if (!hasPages && !hasHelp) return help.dialogs

  return (
    <>
      <Menu
        onOpenChange={(open) => {
          if (open) openingArchive.current = false
        }}
      >
        <MenuTrigger
          render={
            <RailButton
              label={t('Settings')}
              icon={<Settings strokeWidth={1.8} />}
              aria-describedby={dot ? dotId : undefined}
              badge={
                dot && (
                  <StatusDot
                    id={dotId}
                    tone="unread"
                    label={dot}
                    className="absolute right-1.5 top-1.5"
                  />
                )
              }
            />
          }
        />
        <MenuContent
          side="right"
          align="end"
          sideOffset={8}
          className="w-[260px]"
          finalFocus={() => !openingArchive.current}
        >
          {onOpenMyPreferences && (
            <MenuItem
              icon={<SlidersHorizontal className="h-3.5 w-3.5" />}
              onClick={() => onOpenMyPreferences()}
            >
              {t('My preferences')}
            </MenuItem>
          )}
          {onOpenSettings && (
            <MenuItem
              icon={<Settings className="h-3.5 w-3.5" />}
              hint={<Kbd combo="mod+shift+," />}
              onClick={() => onOpenSettings()}
            >
              {t('Team settings')}
            </MenuItem>
          )}
          {onOpenComputers && (
            <MenuItem
              icon={<Monitor className="h-3.5 w-3.5" />}
              hint={<Kbd combo="mod+shift+e" />}
              onClick={() => onOpenComputers()}
            >
              {t('Computers & runtimes')}
            </MenuItem>
          )}
          {onOpenArchive && (
            <MenuItem
              icon={<Archive className="h-3.5 w-3.5" />}
              onClick={() => {
                openingArchive.current = true
                onOpenArchive()
              }}
            >
              {t('Archive')}
            </MenuItem>
          )}
          {hasPages && hasHelp && <MenuSeparator />}
          {hasHelp && (
            <MenuSubmenu
              onOpenChange={(open) => {
                if (open) changelog.markSeen()
              }}
            >
              <MenuSubmenuTrigger
                icon={<CircleHelp className="h-3.5 w-3.5" />}
                chevron={<ChevronRight className="h-3 w-3" />}
              >
                {t('Help')}
              </MenuSubmenuTrigger>
              <MenuContent align="start" className="w-[300px]">
                <HelpMenuItems help={help} />
              </MenuContent>
            </MenuSubmenu>
          )}
        </MenuContent>
      </Menu>
      {help.dialogs}
    </>
  )
}

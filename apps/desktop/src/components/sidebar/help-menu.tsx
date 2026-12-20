// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { ArrowDown, ArrowUpRight, CircleHelp, Info, Keyboard, Palette } from 'lucide-react'

import { api } from '../../api'
import { t } from '../../i18n'
import { CHANGELOG_INDEX_URL } from '../../lib/whatsNew'
import { Kbd } from '../ui/kbd'
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from '../ui/menu'
import { StatusDot } from '../ui/status-dot'

import { useHelpMenu } from './useHelpMenu'

import type { HelpMenuState } from './useHelpMenu'
import type { ChangelogEntry } from '../../types/team'
import type { ReadyUpdate } from '../readyUpdate'

function shortDate(date: string): string {
  const parsed = new Date(`${date}T00:00:00`)

  return Number.isNaN(parsed.getTime())
    ? ''
    : parsed.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

function TimelineDot() {
  return (
    <span className="relative z-10 flex h-4 w-4 items-center justify-center">
      <span className="h-[7px] w-[7px] rounded-full border border-line-control bg-main" />
    </span>
  )
}

function WhatsNewGroup({
  entries,
  onOpenEntry,
}: {
  entries: ChangelogEntry[]
  onOpenEntry: (entry: ChangelogEntry) => void
}) {
  return (
    <MenuGroup>
      <MenuGroupLabel>{t("What's new")}</MenuGroupLabel>
      <div className="relative">
        <span
          aria-hidden
          className="absolute bottom-4 top-4 left-[17.5px] border-l border-line-control"
        />
        {entries.slice(0, 3).map((entry) => (
          <MenuItem
            key={entry.slug}
            icon={<TimelineDot />}
            hint={<span className="normal-case tracking-normal">{shortDate(entry.date)}</span>}
            onClick={() => onOpenEntry(entry)}
          >
            <span className="block truncate">{entry.title}</span>
          </MenuItem>
        ))}
        <MenuItem
          icon={<TimelineDot />}
          hint={<ArrowUpRight className="h-3.5 w-3.5" />}
          onClick={() => void api.appOpenExternal(CHANGELOG_INDEX_URL)}
        >
          {t('Full changelog')}
        </MenuItem>
      </div>
    </MenuGroup>
  )
}

/** The update a restart installs, its download while a newer one replaces it, and
 * the installer when the last restart came back without it. */
function UpdateItems({ update, onUpdate }: { update: ReadyUpdate; onUpdate: () => void }) {
  const { installerUrl } = update

  return (
    <>
      {update.percent === null ? (
        <MenuItem icon={<ArrowDown className="h-3.5 w-3.5" />} onClick={onUpdate}>
          {t('Restart to update to {version}', { version: update.version })}
        </MenuItem>
      ) : (
        <MenuItem
          icon={<ArrowDown className="h-3.5 w-3.5" />}
          hint={<span className="tabular-nums">{update.percent}%</span>}
          disabled
        >
          {t('Downloading Nuphos {version}…', { version: update.version })}
        </MenuItem>
      )}
      {installerUrl && (
        <MenuItem
          icon={<ArrowUpRight className="h-3.5 w-3.5" />}
          onClick={() => void api.appOpenExternal(installerUrl)}
        >
          {t('Download installer')}
        </MenuItem>
      )}
    </>
  )
}

/** Help, or a filled arrow while an update waits; its menu offers the restart. */
function HelpTrigger({ update, unread }: { update: ReadyUpdate | null; unread: boolean }) {
  return (
    <MenuTrigger
      className={clsx(
        'titlebar-no-drag relative flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full outline-none transition-colors',
        update
          ? 'update-notif-enter bg-action-primary text-inverse shadow-sm shadow-black/25 hover:bg-action-primary/90'
          : 'text-tertiary hover:bg-[var(--sidebar-overlay-hover)] hover:text-secondary data-[popup-open]:bg-[var(--sidebar-overlay-active)]',
      )}
      aria-label={
        update ? t('Update ready — version {version}', { version: update.version }) : t('Help')
      }
      title={
        update ? t('Update ready — version {version}', { version: update.version }) : t('Help')
      }
    >
      {update ? (
        <ArrowDown className="h-3.5 w-3.5" strokeWidth={2.4} />
      ) : (
        <CircleHelp className="h-4 w-4" strokeWidth={1.8} />
      )}
      {!update && unread && (
        <StatusDot tone="unread" label={t("What's new")} className="absolute right-0 top-0" />
      )}
    </MenuTrigger>
  )
}

/** The help menu's items: the update, What's new, keyboard shortcuts and the dev palette. */
export function HelpMenuItems({ help }: { help: HelpMenuState }) {
  const { update, changelog, onOpenShortcutsHelp } = help

  return (
    <>
      {update && (
        <>
          <UpdateItems update={update} onUpdate={help.askToUpdate} />
          <MenuSeparator />
        </>
      )}
      {changelog.entries.length > 0 && (
        <>
          <WhatsNewGroup entries={changelog.entries} onOpenEntry={changelog.openEntry} />
          <MenuSeparator />
        </>
      )}
      {onOpenShortcutsHelp && (
        <MenuItem
          icon={<Keyboard className="h-3.5 w-3.5" />}
          hint={<Kbd combo="mod+/" />}
          onClick={() => onOpenShortcutsHelp()}
        >
          {t('Keyboard shortcuts')}
        </MenuItem>
      )}
      <MenuItem icon={<Info className="h-3.5 w-3.5" />} onClick={help.openAbout}>
        {t('About Mexerica')}
      </MenuItem>
      {import.meta.env.DEV && (
        <MenuItem icon={<Palette className="h-3.5 w-3.5" />} onClick={help.togglePalette}>
          Color palette (dev)
        </MenuItem>
      )}
    </>
  )
}

export function SidebarHelpMenu({ onOpenShortcutsHelp }: { onOpenShortcutsHelp?: () => void }) {
  const help = useHelpMenu(onOpenShortcutsHelp)

  return (
    <>
      <Menu
        onOpenChange={(open) => {
          if (open) help.changelog.markSeen()
        }}
      >
        <HelpTrigger update={help.update} unread={help.changelog.unread} />
        <MenuContent side="top" align="end" sideOffset={8} className="w-[300px]">
          <HelpMenuItems help={help} />
        </MenuContent>
      </Menu>
      {help.dialogs}
    </>
  )
}

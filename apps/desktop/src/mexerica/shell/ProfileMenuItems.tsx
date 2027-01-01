import {
  ArrowLeftRight,
  ChartNoAxesColumn,
  ChevronRight,
  LifeBuoy,
  LogOut,
  Megaphone,
  Palette,
  Settings,
  Users,
} from 'lucide-react'

import { api } from '../../api'
import { signOutLocally } from '../../app/signOutLocally'
import { SidebarAccountItems } from '../../components/sidebar/account-items'
import { Kbd } from '../../components/ui/kbd'
import {
  MenuContent,
  MenuItem,
  MenuSegments,
  MenuSeparator,
  MenuSubmenu,
  MenuSubmenuTrigger,
} from '../../components/ui/menu'
import { renderWorkspaceMenuOptions } from '../../components/WorkspaceMenuOptions'
import { toast } from '../../components/ui/toast'
import { useTheme } from '../../hooks/useTheme'
import { t } from '../../i18n'
import { UpdateAccountMenuItem } from '../desktop-updates/UpdateAccountMenuItem'
import { HELP_SECTION } from '../settings/section-keys'
import { requestSettingsSection } from '../settings-link/openSettings'
import { openWhatsNew } from '../whats-new/open'

import type { BreadcrumbOption } from '../../components/toolbar-types'
import type { AccountSummary } from '../../types'
import type { ReactNode } from 'react'

const THEMES = [
  { value: 'light', label: t('Light') },
  { value: 'dark', label: t('Dark') },
  { value: 'system', label: t('System') },
] as const

function Submenu({
  icon,
  label,
  children,
}: {
  icon: ReactNode
  label: string
  children: ReactNode
}) {
  return (
    <MenuSubmenu>
      <MenuSubmenuTrigger
        icon={icon}
        chevron={<ChevronRight aria-hidden className="size-3.5 rtl:rotate-180" />}
      >
        {label}
      </MenuSubmenuTrigger>
      <MenuContent side="inline-end" align="end" className="w-[230px]">
        {children}
      </MenuContent>
    </MenuSubmenu>
  )
}

function ThemeChoice() {
  const { preference, setPreference } = useTheme()

  return (
    <div className="space-y-1.5 px-2.5 py-1.5">
      <div className="flex items-center gap-2.5 text-[13px] text-main">
        <Palette aria-hidden className="mx-px size-3.5 text-tertiary" />
        {t('Appearance')}
      </div>
      <MenuSegments
        label={t('Appearance')}
        value={preference}
        options={THEMES}
        onValueChange={setPreference}
      />
    </div>
  )
}

async function logOutOfAll() {
  if (!(await api.authMayLeave())) return
  const undo = signOutLocally(true)

  try {
    await api.authSignOutAllAccounts()
  } catch (e: unknown) {
    // Said, not downgraded to signing out of this account alone; and
    // this window's drafts come back, since every account stays.
    undo()
    toast.apiError(t('Could not log out'), e)
  }
}

/** What the profile menu holds under the person's name. */
export function ProfileMenuItems({
  usage,
  extra,
  teams = [],
  waiting,
  onOpenSettings,
  onOpenUpdates,
  onLogout,
}: {
  extra?: ReactNode
  /** The pages under Usage; left out when there is none. */
  usage?: ReactNode
  /** Listed only for someone in more than one. */
  teams?: BreadcrumbOption[]
  /** The other signed-in accounts. */
  waiting: AccountSummary[]
  onOpenSettings?: () => void
  onOpenUpdates: () => void
  onLogout: () => void
}) {
  return (
    <>
      {teams.length > 1 && (
        <>
          <div className="max-h-56 overflow-y-auto scrollbar-thin">
            {renderWorkspaceMenuOptions(
              teams.map((team) => ({
                ...team,
                group: t('Your teams'),
                sublabel: team.selected ? t('You are here') : team.sublabel,
              })),
            )}
          </div>
          <MenuSeparator />
        </>
      )}
      {onOpenSettings && (
        <MenuItem
          icon={<Settings className="size-3.5" />}
          hint={<Kbd combo="mod+," />}
          onClick={() => onOpenSettings()}
        >
          {t('Settings')}
        </MenuItem>
      )}
      <ThemeChoice />
      {extra}
      {usage && (
        <Submenu icon={<ChartNoAxesColumn className="size-3.5" />} label={t('Usage')}>
          {usage}
        </Submenu>
      )}
      <Submenu icon={<LifeBuoy className="size-3.5" />} label={t('Help')}>
        <MenuItem
          icon={<LifeBuoy className="size-3.5" />}
          onClick={() => requestSettingsSection(HELP_SECTION)}
        >
          {t('Help and support')}
        </MenuItem>
        <MenuItem icon={<Megaphone className="size-3.5" />} onClick={openWhatsNew}>
          {t("What's new")}
        </MenuItem>
        <UpdateAccountMenuItem onOpen={onOpenUpdates} />
      </Submenu>
      <MenuSeparator />
      {waiting.length > 0 ? (
        <Submenu icon={<ArrowLeftRight className="size-3.5" />} label={t('Switch account')}>
          <SidebarAccountItems waiting={waiting} />
          <MenuSeparator />
          <MenuItem icon={<Users className="size-3.5" />} onClick={() => void logOutOfAll()}>
            {t('Log out of all accounts')}
          </MenuItem>
        </Submenu>
      ) : (
        <SidebarAccountItems waiting={waiting} />
      )}
      <MenuItem icon={<LogOut className="size-3.5" />} onClick={() => onLogout()}>
        {t('Log out')}
      </MenuItem>
    </>
  )
}

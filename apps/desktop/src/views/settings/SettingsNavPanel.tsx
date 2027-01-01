// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { ArrowLeft, RefreshCw, Search } from 'lucide-react'
import { useState } from 'react'

import { DEFAULT_SIDEBAR_WIDTH } from '../../components/sidebar/state'
import {
  SIDEBAR_GROUP_GAP_CLASS,
  SIDEBAR_GROUP_ITEMS_CLASS,
  SIDEBAR_GROUP_TITLE_CLASS,
  SIDEBAR_PANEL_PADDING_CLASS,
  SIDEBAR_ROW_CLASS,
  SidebarNavIcon,
  SidebarNavItem,
} from '../../components/SidebarNavItem'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { t } from '../../i18n'
import { hasComputer } from '../../mexerica/computer/here'
import { openUpdates, UPDATES_SETTINGS_KEY } from '../../mexerica/desktop-updates/open'
import { SettingsModeSwitch } from '../../mexerica/settings/SettingsModeSwitch'

import { filterSettingsNavGroups } from './settingsNav'

import type { SettingsNavGroup } from './settingsNav'

const updateSearch: SettingsNavGroup = {
  title: t('Updates'),
  items: [
    {
      key: UPDATES_SETTINGS_KEY,
      label: t('Check for updates'),
      icon: RefreshCw,
      keywords: [
        t('Updates'),
        t('Update available'),
        t('Install updates automatically'),
        t('Download installer'),
      ],
    },
  ],
}

export function SettingsNav({
  pages,
  groups,
  section,
  onSelect,
  onBack,
}: {
  /** What the list shows; the search looks through `groups`. */
  pages: SettingsNavGroup[]
  groups: SettingsNavGroup[]
  /** The page in view. */
  section: string
  onSelect: (key: string, found: boolean) => void
  onBack: () => void
}) {
  const [query, setQuery] = useState('')
  const searching = Boolean(query.trim())
  const visible = searching
    ? filterSettingsNavGroups(hasComputer() ? [updateSearch, ...groups] : groups, query)
    : pages
  const firstMatch = visible.at(0)?.items.at(0)
  const select = (key: string) =>
    key === UPDATES_SETTINGS_KEY ? openUpdates() : onSelect(key, searching)

  return (
    <aside
      style={{ width: DEFAULT_SIDEBAR_WIDTH }}
      className={clsx(SIDEBAR_PANEL_PADDING_CLASS, 'flex flex-shrink-0 flex-col')}
    >
      <SidebarNavItem
        active={false}
        onClick={onBack}
        label={t('Back to app')}
        icon={<SidebarNavIcon icon={ArrowLeft} />}
      />
      <InputGroup
        render={<label />}
        className={clsx(
          SIDEBAR_ROW_CLASS,
          'mb-3 mt-2 flex items-center bg-[var(--sidebar-overlay-hover)] text-tertiary',
        )}
      >
        <SidebarNavIcon icon={Search} />
        <InputGroupInput
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && firstMatch) select(firstMatch.searchTarget ?? firstMatch.key)
            if (e.key === 'Escape' && query) {
              e.stopPropagation()
              setQuery('')
            }
          }}
          placeholder={t('Search')}
          aria-label={t('Search settings')}
          className="text-main placeholder:text-tertiary [&::-webkit-search-cancel-button]:hidden"
        />
      </InputGroup>
      <nav className="flex-1 overflow-y-auto scrollbar-thin">
        {visible.map((group) => (
          <div key={group.title} className={SIDEBAR_GROUP_GAP_CLASS}>
            {group.title && <div className={SIDEBAR_GROUP_TITLE_CLASS}>{group.title}</div>}
            <div className={SIDEBAR_GROUP_ITEMS_CLASS}>
              {group.items.map((item) => (
                <SidebarNavItem
                  key={item.key}
                  active={section === item.key}
                  onClick={() => select(item.searchTarget ?? item.key)}
                  label={item.label}
                  icon={<SidebarNavIcon icon={item.icon} />}
                />
              ))}
            </div>
          </div>
        ))}
        {visible.length === 0 && (
          <div className={SIDEBAR_GROUP_TITLE_CLASS}>{t('No matching settings')}</div>
        )}
      </nav>
      <SettingsModeSwitch />
    </aside>
  )
}

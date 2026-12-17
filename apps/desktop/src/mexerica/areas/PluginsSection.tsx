import { CalendarDays, ListChecks, NotebookPen, Users } from 'lucide-react'

import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { SectionHeader } from '../../views/settings/shared'

import { setAreaHidden, useHiddenAreas } from './visibility'

import type { AreaKey } from './visibility'
import type { LucideIcon } from 'lucide-react'

const AREAS: { key: AreaKey; label: () => string; hint: () => string; icon: LucideIcon }[] = [
  {
    key: 'tasks',
    label: () => t('My tasks'),
    hint: () => t('Your private to-do list, with a quick task to the Inbox.'),
    icon: ListChecks,
  },
  {
    key: 'people',
    label: () => t('People'),
    hint: () => t('Contacts with categories, dates and routines.'),
    icon: Users,
  },
  {
    key: 'notes',
    label: () => t('Notes'),
    hint: () => t('Quick notes with categories and search.'),
    icon: NotebookPen,
  },
  {
    key: 'agenda',
    label: () => t('Automation calendar'),
    hint: () => t('The calendar of your Bots’ scheduled automations.'),
    icon: CalendarDays,
  },
]

/** Turn each personal area on or off for yourself on this computer. Turning one off keeps its data. */
export function PluginsSection({ userId }: { userId: string }) {
  const hidden = useHiddenAreas(userId)

  return (
    <div className="mx-auto max-w-[640px] px-8 py-10">
      <SectionHeader
        title={t('Plugins')}
        description={t(
          'Choose which areas appear for you on this computer. Turning one off only hides it from the sidebar and its links; nothing it holds is deleted.',
        )}
      />
      <ul className="mt-4 divide-y divide-main">
        {AREAS.map(({ key, label, hint, icon: Icon }) => (
          <li key={key} className="flex items-center gap-3 py-3">
            <Icon className="size-4 shrink-0 text-secondary" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium text-main">{label()}</p>
              <p className="text-[12px] text-tertiary">{hint()}</p>
            </div>
            <Switch
              label={label()}
              checked={!hidden.has(key)}
              onChange={(on) => void setAreaHidden(userId, key, !on)}
            />
          </li>
        ))}
      </ul>
    </div>
  )
}

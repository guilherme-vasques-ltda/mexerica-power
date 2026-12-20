// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { BookmarkCheck, CalendarDays, ListChecks, NotebookPen, Users } from 'lucide-react'

import { t } from '../../i18n'

import type { AreaKey } from './visibility'
import type { LucideIcon } from 'lucide-react'

/** The personal areas a person turns on or off, as the Plugins page shows them. */
export const AREAS: { key: AreaKey; label: () => string; hint: () => string; icon: LucideIcon }[] =
  [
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
    {
      key: 'autosave',
      label: () => t('Save on their own'),
      hint: () =>
        t(
          'Berga and your Bots keep decisions, summaries and contacts in Notes and People without asking.',
        ),
      icon: BookmarkCheck,
    },
  ]

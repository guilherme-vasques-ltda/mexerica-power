import { t } from '../../i18n/index.ts'

/** What the chat shows while a Bot uses a calendar tool, in the app's language. */
export function calendarToolLabel(tool: string): string | null {
  switch (tool) {
    case 'calendar_sources':
      return t('See your calendars')
    case 'calendar_events':
      return t('Read appointments')
    case 'calendar_create_event':
      return t('Create appointment')
    case 'calendar_update_event':
      return t('Change appointment')
    case 'calendar_delete_event':
      return t('Delete appointment')
    default:
      return null
  }
}

import { t } from '../../i18n/index.ts'

/** What the chat shows while a Bot uses a Calendly tool, in the app's language. */
export function calendlyToolLabel(tool: string): string | null {
  switch (tool) {
    case 'calendly_accounts':
      return t('See your Calendly accounts')
    case 'calendly_events':
      return t('Read Calendly meetings')
    case 'calendly_meeting':
      return t('Read a Calendly meeting')
    case 'calendly_event_types':
      return t('See Calendly links')
    case 'calendly_available_times':
      return t('See open times in Calendly')
    case 'calendly_single_use_link':
      return t('Create a single-use Calendly link')
    default:
      return null
  }
}

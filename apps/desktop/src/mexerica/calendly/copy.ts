import { t } from '../../i18n/index.ts'

import type { CalendlyError } from '../../../shared/mexerica/calendly.ts'

/** Why connecting or changing Calendly did not work, in the app's language. */
export function calendlyErrorText(reason: CalendlyError): string {
  switch (reason) {
    case 'key_invalid':
      return t('Calendly did not accept this key. Copy it again from Calendly and paste it here.')
    case 'missing_permission':
      return t(
        'This key cannot see your Calendly account. Create a new key with the permissions listed here.',
      )
    case 'too_many':
      return t('You reached the limit of 10 Calendly accounts.')
    case 'unavailable':
      return t('Not available on this server yet')
    case 'reconnect':
      return t('Calendly stopped accepting this key. Paste a new key.')
    case 'failed':
      return t('Try again in a moment.')
  }
}

/** What a Calendly permission lets Mexerica do, in plain words. */
export function calendlyScopeText(scope: string): string {
  switch (scope) {
    case 'users:read':
      return t('See your account')
    case 'event_types:read':
      return t('See your event types and open times')
    case 'scheduled_events:read':
      return t('See your meetings')
    case 'scheduled_events:write':
      return t('Book and cancel meetings')
    case 'scheduling_links:write':
      return t('Create single-use links')
    case 'webhooks:write':
      return t('Tell Mexerica when someone books or cancels')
    default:
      return scope
  }
}

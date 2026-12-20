import { t } from '../../i18n/index.ts'

import type {
  FeedError,
  GoogleCalendarError,
  GoogleCalendarFeed,
} from '../../../shared/mexerica/google-calendar.ts'

/** Why a Google sign-in did not finish, in the app's language. */
export function googleCalendarErrorText(reason: GoogleCalendarError): string {
  switch (reason) {
    case 'cancelled':
      return t('The sign-in was cancelled.')
    case 'expired':
      return t('This sign-in expired or was started elsewhere. Start it again.')
    case 'unavailable':
      return t('Not available on this server yet')
    case 'wrong_scopes':
      return t(
        'Google did not grant access to your calendar. Connect again and tick every box on the Google page.',
      )
    case 'failed':
      return t('Try again in a moment.')
  }
}

/** Why a calendar link was not added, in the app's language. */
export function feedErrorText(reason: FeedError): string {
  switch (reason) {
    case 'invalid':
      return t('Paste a link that starts with https:// or webcal://.')
    case 'private_address':
      return t('This link points to a private network address. Use a public calendar link.')
    case 'unreachable':
      return t('Could not open this link. Check that it is public and try again.')
    case 'too_large':
      return t('This calendar is too large to add.')
    case 'not_calendar':
      return t('This link is not a calendar (.ics).')
    case 'limit':
      return t('You reached the limit of 20 calendar links.')
    case 'failed':
      return t('Try again in a moment.')
  }
}

export function feedStatusText(status: GoogleCalendarFeed['status']): string {
  switch (status) {
    case 'ok':
      return t('Up to date')
    case 'pending':
      return t('Checking…')
    case 'error':
      return t('Could not read this link')
  }
}

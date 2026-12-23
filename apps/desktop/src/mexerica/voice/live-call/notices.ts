import { t } from '../../../i18n/index.ts'
import { microphoneMissingText } from '../microphone.ts'

import type { EndReason } from '../relay-contract'
import type { CallEnd } from './state'

/** The server's warning that the call ends soon, in the language of the app. */
export function endingText(reason: EndReason | 'other', seconds: number) {
  switch (reason) {
    case 'silence':
      return t('The call ends in {seconds} s because of silence. Say something to keep going.', {
        seconds,
      })
    case 'limit':
      return t('The call reaches its time limit in {seconds} s.', { seconds })
    case 'connection':
      return t('The voice connection reaches its time limit in {seconds} s.', { seconds })
    case 'server':
      return t('The server is restarting. The call ends in {seconds} s.', { seconds })
    case 'goodbye':
    case 'hangup':
    case 'dropped':
    case 'provider':
    case 'key':
    case 'busy':
    case 'protocol':
    case 'consent':
    case 'lost':
    case 'other':
    default:
      return t('The call ends in {seconds} s.', { seconds })
  }
}

/** Why the call ended, by the server's code; a code this app does not know reads as a plain end. */
export function endedText(reason: CallEnd) {
  switch (reason) {
    case 'silence':
      return t('The call ended after a long silence.')
    case 'goodbye':
      return t('The call ended with a goodbye.')
    case 'limit':
      return t('The call reached its time limit.')
    case 'hangup':
      return t('You hung up.')
    case 'dropped':
      return t('The connection to the server dropped.')
    case 'provider':
      return t('The voice provider stopped the call. Try again.')
    case 'key':
      return t('The provider did not accept your key. Check it in Settings > Voice.')
    case 'busy':
      return t('The voice provider is busy. Try again in a moment.')
    case 'protocol':
      return t('The call ended because of an error in the app. Update the app and try again.')
    case 'server':
      return t('The server ended the call. Try again in a moment.')
    case 'consent':
      return t('The call ended because AI sharing or access to this account changed.')
    case 'connection':
      return t('The voice connection reached its time limit. Call again.')
    case 'lost':
      return t(
        'The connection to the voice service was lost and could not be restored. Call again.',
      )
    case 'microphone':
      return t('Could not open the microphone. Allow the app to use it in your system settings.')
    case 'microphone_missing':
      return microphoneMissingText()
    case 'other':
    default:
      return t('The call ended.')
  }
}

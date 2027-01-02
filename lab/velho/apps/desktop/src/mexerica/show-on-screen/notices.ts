import { t } from '../../i18n'
import { microphoneMissingText } from '../voice/microphone'

import type { ShowOnScreenNotice } from '../../../shared/mexerica/show-on-screen'

export function noticeText(notice: ShowOnScreenNotice): string {
  switch (notice) {
    case 'paused_for_meeting':
      return t('A meeting is being recorded and uses the microphone. Try again when it ends.')
    case 'mic_busy':
      return t('The microphone is already recording in a conversation. Finish that first.')
    case 'mic_unavailable':
      return t('Check microphone permission in your system settings and try again.')
    case 'mic_missing':
      return microphoneMissingText()
    case 'no_team':
      return t('Sign in and open a team before using this shortcut.')
    case 'no_conversation':
      return t('Open the conversation that should get the question, then press the shortcut again.')
    case 'team_changed':
      return t('You changed teams, so the picture and the question were discarded.')
    case 'voice_failed':
      return t(
        'Your voice could not be turned into text. The picture and the question were not sent. Try again.',
      )
    case 'permission':
      return t('Screen recording is off. Allow it to frame part of the screen.')
    case 'protected':
      return t(
        'A protected window, such as a bank or password manager, is open. Minimize it and try again.',
      )
    case 'unsupported':
      return t(
        'This system does not let the app show the screen to frame it. Attach a picture in the conversation instead.',
      )
    case 'capture_failed':
      return t('The screen could not be read. Try again.')
    case 'sent':
      return t('Picture and question sent.')
    case 'handed':
      return t(
        'The conversation is sending the picture and the question. Check there that they went out.',
      )
    case 'saved_draft':
      return t('Not sent yet. The picture and the question are in the conversation draft.')
  }
}

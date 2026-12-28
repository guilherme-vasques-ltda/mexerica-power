// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The microphone permission of this Mac, as the panel's voice reads it and asks for it.
import { systemPreferences } from 'electron'

export const microphone = {
  granted: () => systemPreferences.getMediaAccessStatus('microphone') === 'granted',
  ask: () => systemPreferences.askForMediaAccess('microphone'),
}

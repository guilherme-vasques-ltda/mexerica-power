// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n/index.ts'

import type { MobileSimulatorErrorCode } from '../../../shared/mexerica/mobile-simulator.ts'

/** The one place bridge error codes become translated sentences. */
export function errorText(code: MobileSimulatorErrorCode): string {
  switch (code) {
    case 'timeout':
      return t('The simulator took too long to answer. Try again.')
    case 'device-not-found':
      return t('This device is no longer available. Pick another one.')
    case 'failed':
    case 'invalid-input':
      return t('Could not finish this action on the simulator. Try again.')
    case 'unsupported':
      return t('This action is not available on this device.')
    case 'unsupported-platform':
      return t('iPhone simulators need a Mac with Xcode.')
    case 'xcode-missing':
      return t('Install Xcode from the App Store to use the iPhone simulator.')
    case 'sdk-missing':
      return t('Install Android Studio to use the Android emulator.')
    case 'emulator-missing':
      return t(
        "Android Studio is installed, but the emulator is missing. Add it in Android Studio's SDK Manager.",
      )
  }
}

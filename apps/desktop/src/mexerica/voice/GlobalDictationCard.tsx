import {
  DEFAULT_GLOBAL_DICTATION_ENABLED,
  DEFAULT_GLOBAL_DICTATION_SHORTCUT,
} from '../../../../../packages/personal-areas/src/global-dictation'
import { t } from '../../i18n'

import { globalDictation } from './globalDictationSession'
import { GlobalShortcutCard } from './GlobalShortcutCard'

/**
 * Settings for the system-wide dictation shortcut. On by default; the main process saves the
 * choice and registers the shortcut at launch. Every dictation lands on the clipboard.
 */
export function GlobalDictationCard() {
  const { api } = window

  return (
    <GlobalShortcutCard
      initial={{
        enabled: DEFAULT_GLOBAL_DICTATION_ENABLED,
        shortcut: DEFAULT_GLOBAL_DICTATION_SHORTCUT,
      }}
      read={api?.globalDictationGetState && (() => api.globalDictationGetState!())}
      configure={api?.globalDictationConfigure && ((patch) => api.globalDictationConfigure!(patch))}
      onOff={() => globalDictation.cancel()}
      title={t('Dictate in other apps')}
      description={t('Press the shortcut in any app and speak. Press it again to copy the text.')}
      footer={t('Up to 5 minutes per dictation. Pauses while a meeting is being recorded.')}
      label={t('Dictation shortcut')}
      offDescription={t('Off. The microphone button inside the app still works.')}
    />
  )
}

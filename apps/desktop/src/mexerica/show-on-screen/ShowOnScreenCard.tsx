import { DEFAULT_SHOW_ON_SCREEN_SHORTCUT } from '../../../shared/mexerica/show-on-screen'
import { t } from '../../i18n'
import { GlobalShortcutCard } from '../voice/GlobalShortcutCard'

import { showOnScreen } from './showOnScreenSession'

/** Settings for the "Show on screen" shortcut, on by default. */
export function ShowOnScreenCard() {
  return (
    <GlobalShortcutCard
      initial={{ enabled: true, shortcut: DEFAULT_SHOW_ON_SCREEN_SHORTCUT }}
      read={window.api?.showOnScreenGetState}
      configure={window.api?.showOnScreenConfigure}
      onOff={() => showOnScreen.cancel()}
      title={t('Show on screen')}
      description={t(
        'Press the shortcut in any app, frame part of the screen and ask out loud. Your voice is transcribed when you finish speaking. The picture and the question are only sent when you press Send.',
      )}
      footer={t(
        'Up to 5 minutes per question. The picture is discarded if you cancel, change teams or something fails.',
      )}
      label={t('Show on screen shortcut')}
      offDescription={t('Off. You can still attach a picture in the conversation.')}
    />
  )
}

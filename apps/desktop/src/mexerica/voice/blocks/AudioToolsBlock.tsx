import { t } from '../../../i18n'
import { SettingsCard } from '../SettingsCard'

import { VoiceTag } from './VoiceTag'

/** Audio tools for Bots: shown ahead of time, with nothing to switch on yet. */
export function AudioToolsBlock() {
  return (
    <SettingsCard
      title={t('Audio tools for Bots')}
      tag={<VoiceTag tone="soon">{t('Coming soon')}</VoiceTag>}
      description={t(
        'Soon your Bots will be able to create audio, like narration and voices, with a service you connect.',
      )}
    >
      <p className="px-4 py-3 text-[12px] text-tertiary">
        {t('Nothing to set up yet. Nothing here is used or billed.')}
      </p>
    </SettingsCard>
  )
}

import { t } from '../../i18n'

import { VoiceTag } from './blocks/VoiceTag'

import type { BotVoiceBadge as Badge } from './bot-voice'
import type { VoiceTagTone } from './blocks/VoiceTag'

const TONE: Record<Badge, VoiceTagTone> = { live: 'good', 'read-aloud': 'paid', none: 'soon' }

const botVoiceBadgeText = (badge: Badge) =>
  badge === 'live'
    ? t('Reads aloud and takes calls')
    : badge === 'read-aloud'
      ? t('Reads aloud, no calls')
      : t('No voice')

/** What a Bot can do with voice, in a few words, as the server worked it out. */
export function BotVoiceBadge({ badge }: { badge: Badge }) {
  return <VoiceTag tone={TONE[badge]}>{botVoiceBadgeText(badge)}</VoiceTag>
}

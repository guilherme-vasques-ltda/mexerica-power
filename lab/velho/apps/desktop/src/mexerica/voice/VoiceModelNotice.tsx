import { locale, t } from '../../i18n'

import { voiceModelProviderName } from './providers'
import { ProviderVoiceNotice } from './VoiceSample'

import type {
  VoiceModelFunction,
  VoiceModelProvider,
} from '../../../shared/mexerica/voice/model-catalog'

export function VoiceModelNotice({
  area,
  provider,
  note,
  end,
}: {
  area: VoiceModelFunction
  provider?: VoiceModelProvider
  note?: string | null
  end?: string
}) {
  const gateway = provider === 'openrouter' || provider === 'vercel'

  return (
    <>
      {area === 'tts' && provider && <ProviderVoiceNotice provider={provider} />}
      {area === 'tts' && provider === 'qwen' && (
        <p className="text-[12px] text-secondary">
          {t(
            'The text goes to Alibaba Cloud in Singapore, which may keep the text and the audio for up to 30 days, or longer if the law or security requires it.',
          )}
        </p>
      )}
      {gateway ? (
        <p className="text-[12px] text-secondary">
          {t(
            'Your {gateway} account pays. The service sends your input to the selected model’s provider.',
            { gateway: voiceModelProviderName(provider) },
          )}
        </p>
      ) : (
        note && <p className="text-[12px] text-secondary">{note}</p>
      )}
      {end && (
        <p className="text-[12px] text-warning">
          {t('Available until {time}.', {
            time: new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(
              new Date(end),
            ),
          })}
        </p>
      )}
    </>
  )
}

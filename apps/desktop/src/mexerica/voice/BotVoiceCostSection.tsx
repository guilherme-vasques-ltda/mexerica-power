import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'

import { approxUsd, COST_BLOCKS, estimateText, usedText } from './cost'
import { costBlockName } from './cost-names'
import { SettingsCard, SettingsRow } from './SettingsCard'
import { useBotCost } from './use-voice-cost'
import { useVoiceCapabilities } from './use-voice'

/** A Bot's voice use this month on its maker's keys, for its maker only: an estimate. */
export function BotVoiceCostSection({ bot, owned }: { bot: string; owned: boolean }) {
  const userId = useCurrentUser()?.id ?? ''
  const offer = useVoiceCapabilities(userId)
  const offered = Boolean(owned && offer?.cost)
  const cost = useBotCost(userId, bot, offered)

  if (!offered || !cost) return null
  const used = COST_BLOCKS.filter((block) => cost.blocks[block].uses > 0)

  return (
    <SettingsCard
      title={t('Voice use this month')}
      description={t(
        "What this Bot used with your keys, at the providers' public prices. An estimate: the invoice from your provider is the one that counts.",
      )}
    >
      {used.length === 0 ? (
        <p className="px-4 py-3 text-[12px] text-tertiary">
          {t('Not used on your keys this month.')}
        </p>
      ) : (
        <>
          {used.map((block) => (
            <SettingsRow
              key={block}
              label={costBlockName(block)}
              description={usedText(block, cost.blocks[block])}
              control={
                <span className="text-[13px] tabular-nums text-secondary">
                  {estimateText(cost.blocks[block])}
                </span>
              }
            />
          ))}
          <SettingsRow
            label={t('Estimate for the month')}
            control={
              <span className="text-[13px] font-semibold tabular-nums text-main">
                {cost.estimateUsd === null ? t('No estimate') : approxUsd(cost.estimateUsd)}
              </span>
            }
          />
        </>
      )}
    </SettingsCard>
  )
}

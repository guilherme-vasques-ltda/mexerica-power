import clsx from 'clsx'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { approxUsd, COST_BLOCKS, dayText, estimateText, usdText, usedText } from '../cost'
import { costBlockName } from '../cost-names'
import { SettingsCard, SettingsRow } from '../SettingsCard'
import { useSaveCostCap } from '../use-voice-cost'

import { CostCalculator } from './CostCalculator'

import type { VoiceCost } from '../cost'

const CAP_CHOICES = [5, 10, 25, 50, 100] as const

/**
 * The month on the person's own keys, block by block, at the providers' list prices: always an
 * estimate. Below it, the optional monthly cap (none until the person picks one) and the calculator.
 */
export function VoiceCostCard({ userId, cost }: { userId: string; cost: VoiceCost }) {
  const save = useSaveCostCap(userId)
  const cap = cost.cap.usd
  const choices =
    cap !== null && !(CAP_CHOICES as readonly number[]).includes(cap)
      ? [...CAP_CHOICES, cap].sort((a, b) => a - b)
      : CAP_CHOICES

  return (
    <>
      <SettingsCard
        title={t('Use and cost this month')}
        description={t(
          "Voice used with your own keys, at the providers' public prices checked on {day}. An estimate: the invoice from your provider is the one that counts.",
          { day: dayText(cost.checkedAt) },
        )}
      >
        {COST_BLOCKS.map((block) => (
          <SettingsRow
            key={block}
            label={costBlockName(block)}
            description={
              cost.blocks[block].uses ? usedText(block, cost.blocks[block]) : t('Not used')
            }
            control={
              <span className="text-[13px] tabular-nums text-secondary">
                {cost.blocks[block].uses ? estimateText(cost.blocks[block]) : '—'}
              </span>
            }
          />
        ))}
        <SettingsRow
          label={t('Estimate for the month')}
          description={t('Only what has a published price; the rest shows "No estimate".')}
          control={
            <span className="text-[13px] font-semibold tabular-nums text-main">
              {cost.estimateUsd === null ? t('No estimate') : approxUsd(cost.estimateUsd)}
            </span>
          }
        />
      </SettingsCard>
      <SettingsCard
        title={t('Monthly cap')}
        footer={
          <>
            {t(
              'When the cap is reached, reading aloud, dictation with your key, voice previews and new live calls stop until next month. Audio tools for Bots and audio and video transcription only count toward the estimate: they are not stopped.',
            )}{' '}
            {t(
              'The cap is a help, not a guarantee: it works from estimates, and the real spend can go a little over the amount you pick.',
            )}
          </>
        }
      >
        <SettingsRow label={t('Stop voice at')} description={<CapStatus cost={cost} />}>
          <div className="flex flex-wrap gap-2" role="group" aria-label={t('Monthly cap')}>
            <Button
              size="xs"
              variant={cap === null ? 'primary' : 'secondary'}
              aria-pressed={cap === null}
              disabled={save.isPending}
              onClick={() => save.mutate(null)}
            >
              {t('No cap')}
            </Button>
            {choices.map((usd) => (
              <Button
                key={usd}
                size="xs"
                variant={cap === usd ? 'primary' : 'secondary'}
                aria-pressed={cap === usd}
                disabled={save.isPending}
                onClick={() => save.mutate(usd)}
              >
                <span className="tabular-nums">{usdText(usd)}</span>
              </Button>
            ))}
          </div>
        </SettingsRow>
      </SettingsCard>
      <CostCalculator prices={cost.prices} />
    </>
  )
}

export function CapStatus({ cost }: { cost: VoiceCost }) {
  const { usd, state } = cost.cap
  const spent = approxUsd(cost.estimateUsd ?? 0)

  if (usd === null || state === 'none')
    return (
      <span>{t('No cap: cost never stops your voice. The estimate above stays visible.')}</span>
    )
  const text =
    state === 'reached'
      ? t('Cap reached: {spent} of {cap}. Voice that uses your keys is stopped until next month.', {
          spent,
          cap: usdText(usd),
        })
      : state === 'near'
        ? t('Close to the cap: {spent} of {cap}.', { spent, cap: usdText(usd) })
        : t('{spent} of {cap} this month.', { spent, cap: usdText(usd) })

  return (
    <span
      role={state === 'ok' ? undefined : 'status'}
      className={clsx(
        'tabular-nums',
        state === 'near' && 'text-warning',
        state === 'reached' && 'text-error',
      )}
    >
      {text}
    </span>
  )
}

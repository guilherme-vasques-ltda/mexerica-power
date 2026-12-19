import { t } from '../../../i18n'
import { estimateText, usedText } from '../cost'

import type { CostBlock, VoiceCost } from '../cost'

/** Under a block: what it used this month on the person's keys and about what it cost. */
export function CostLine({
  block,
  cost,
}: {
  block: CostBlock
  cost: VoiceCost | null | undefined
}) {
  if (!cost) return null
  const used = cost.blocks[block]

  return (
    <p className="mt-2 text-[12px] tabular-nums text-tertiary">
      {used.uses === 0
        ? t('Not used on your keys this month.')
        : t('This month on your keys: {use}, {estimate}', {
            use: usedText(block, used),
            estimate: estimateText(used),
          })}
    </p>
  )
}

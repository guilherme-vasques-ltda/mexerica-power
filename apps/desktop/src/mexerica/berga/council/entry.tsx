import { seedChannelComposer } from '../../../components/channels/channelSeed'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import type { CouncilDraft, CouncilRequest } from '../../../../shared/mexerica/council'

export function askBergaInstead(draft: CouncilDraft) {
  const text = [
    draft.question,
    ...(
      [
        [t('Alternatives'), draft.options],
        [t('Facts'), draft.facts],
        [t('Decision constraints'), draft.constraints],
      ] as const
    )
      .filter(([, lines]) => lines.length)
      .map(([label, lines]) => `${label}\n${lines.map((line) => `- ${line}`).join('\n')}`),
  ].join('\n\n')

  seedChannelComposer(draft.originSessionId, text, { append: true })
}

export function addCouncilPlan(request: CouncilRequest) {
  if (!request.result) return
  const lead = t('Draft a plan for this decision for me to review.')
  const text = [lead, request.question, request.result.recommendation].join('\n\n')

  seedChannelComposer(request.originSessionId, text, { append: true })
}

export function CouncilReadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-[12px] text-secondary">
      <span role="status">{t('Could not load Council.')}</span>
      <Button size="sm" variant="secondary" onClick={onRetry}>
        {t('Retry')}
      </Button>
    </div>
  )
}
